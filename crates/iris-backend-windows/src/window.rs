//! Borderless Win32 window and the thread message pump.
//!
//! The window class is registered once per process. [`pump_messages`] drains
//! the queue on the thread that created the windows. `WM_DISPLAYCHANGE` is
//! recorded for the daemon tick. The HWND values copied into [`NativeWindow`]
//! stay valid until [`DesktopWindow`] is dropped, and the caller drops any
//! wgpu surface before that.

use std::num::NonZeroIsize;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::OnceLock;

use raw_window_handle::{
    DisplayHandle, HandleError, HasDisplayHandle, HasWindowHandle, RawDisplayHandle,
    RawWindowHandle, Win32WindowHandle, WindowHandle, WindowsDisplayHandle,
};

use crate::inject::parent_under_desktop;
use crate::Error;

const CLASS_NAME: &[u16] = &[
    b'I' as u16,
    b'r' as u16,
    b'i' as u16,
    b's' as u16,
    b'W' as u16,
    b'a' as u16,
    b'l' as u16,
    b'l' as u16,
    b'p' as u16,
    b'a' as u16,
    b'p' as u16,
    b'e' as u16,
    b'r' as u16,
    0,
];

static DISPLAY_CHANGED: AtomicBool = AtomicBool::new(false);
static EXPLORER_RESTARTED: AtomicBool = AtomicBool::new(false);
static PENDING_DISPLAY: AtomicBool = AtomicBool::new(false);
static POWER_EVENT: AtomicU32 = AtomicU32::new(0);
static CLASS_INSTANCE: OnceLock<isize> = OnceLock::new();
static TASKBAR_CREATED_MSG: OnceLock<u32> = OnceLock::new();

/// Enable Per-Monitor V2 DPI awareness for the daemon process.
#[allow(unsafe_code)]
pub fn enable_dpi_awareness() {
    use windows::Win32::UI::HiDpi::{
        SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2,
    };
    use windows::Win32::UI::WindowsAndMessaging::SetProcessDPIAware;

    // SAFETY: Process-wide DPI awareness setup called once before creating windows.
    if unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) }.is_err()
    {
        let _ = unsafe { SetProcessDPIAware() };
    }
}

/// True when this process can no longer open the input desktop.
///
/// Windows locks the session by switching to the secure desktop. A normal
/// process cannot open that desktop, so the open call fails. The call does not
/// switch or change the desktop.
#[allow(unsafe_code)]
pub fn session_locked() -> bool {
    use windows::Win32::System::StationsAndDesktops::{
        CloseDesktop, OpenInputDesktop, DESKTOP_ACCESS_FLAGS, DESKTOP_CONTROL_FLAGS,
        DESKTOP_SWITCHDESKTOP,
    };

    // SAFETY: `OpenInputDesktop` returns a desktop handle that is closed below
    // before this function returns. The desktop is never switched.
    match unsafe {
        OpenInputDesktop(
            DESKTOP_CONTROL_FLAGS(0),
            false,
            DESKTOP_ACCESS_FLAGS(DESKTOP_SWITCHDESKTOP.0),
        )
    } {
        Ok(desktop) => {
            let _ = unsafe { CloseDesktop(desktop) };
            false
        }
        Err(_) => true,
    }
}

/// The current Windows desktop wallpaper path, or an empty string when
/// Windows has no single image (a solid color or a slideshow). An empty
/// value cannot be restored later, so callers must not overwrite a saved
/// path with it.
#[allow(unsafe_code)]
pub fn desktop_wallpaper_path() -> String {
    use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPI_GETDESKWALLPAPER};

    let mut buf = vec![0u16; 1024];
    // SAFETY: SPI_GETDESKWALLPAPER writes a null-terminated wide string
    // into the buffer. `buf` outlives the call and has room for the path.
    let result = unsafe {
        SystemParametersInfoW(
            SPI_GETDESKWALLPAPER,
            buf.len() as u32,
            Some(buf.as_mut_ptr() as *mut core::ffi::c_void),
            Default::default(),
        )
    };
    if result.is_err() {
        return String::new();
    }
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end])
}

/// Set the Windows desktop wallpaper to `path` and keep it after sign-out.
/// An empty path is refused so a missing save cannot blank the desktop.
#[allow(unsafe_code)]
pub fn set_desktop_wallpaper(path: &str) -> Result<(), Error> {
    use windows::Win32::UI::WindowsAndMessaging::{
        SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETDESKWALLPAPER,
    };

    if path.trim().is_empty() {
        return Err(Error::Win32(
            "refusing to set an empty desktop wallpaper".to_owned(),
        ));
    }
    let wide: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY: `wide` is null-terminated and outlives the call.
    // SPIF_UPDATEINIFILE persists the choice in the user profile, so it
    // survives a restart and an uninstall. SPIF_SENDCHANGE broadcasts
    // the change to running shell windows.
    unsafe {
        SystemParametersInfoW(
            SPI_SETDESKWALLPAPER,
            0,
            Some(wide.as_ptr() as *mut core::ffi::c_void),
            SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
        )
    }
    .map_err(|err| Error::Win32(format!("set desktop wallpaper failed: {err}")))
}

/// What the last pump observed.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PumpEvent {
    /// The queue had no display-change message.
    None,
    /// A top-level window received `WM_DISPLAYCHANGE` or `WM_DPICHANGED`.
    DisplayChange,
    /// Explorer restarted (`TaskbarCreated`).
    ExplorerRestart,
    /// The machine is suspending (`PBT_APMSUSPEND`).
    PowerSuspend,
    /// The machine resumed (`PBT_APMRESUMEAUTOMATIC`).
    PowerResume,
}

/// Copy of an HWND the renderer can turn into a wgpu surface.
///
/// The integers do not own the window. [`DesktopWindow`] does, and it must
/// outlive every surface created from this value.
#[derive(Debug, Clone, Copy)]
pub struct NativeWindow {
    hwnd: isize,
    hinstance: isize,
}

/// A window created on the daemon thread.
pub struct DesktopWindow {
    hwnd: isize,
    hinstance: isize,
}

impl DesktopWindow {
    /// Borderless visible window covering `x,y,width,height` in virtual-screen pixels.
    pub fn open(x: i32, y: i32, width: u32, height: u32) -> Result<Self, Error> {
        create_window(x, y, width.max(1), height.max(1), true)
    }

    /// Hidden top-level window so the thread receives `WM_DISPLAYCHANGE`.
    pub fn message_window() -> Result<Self, Error> {
        create_window(0, 0, 1, 1, false)
    }

    /// HWND bits. Zero is not a window this constructor returns.
    pub fn hwnd(&self) -> isize {
        self.hwnd
    }

    /// Handle wgpu can own. The real HWND stays with this window.
    pub fn handle(&self) -> NativeWindow {
        NativeWindow {
            hwnd: self.hwnd,
            hinstance: self.hinstance,
        }
    }

    /// Current window size in physical pixels (the rect, not DPI scaled).
    #[allow(unsafe_code)]
    pub fn size(&self) -> (u32, u32) {
        use windows::Win32::Foundation::{HWND, RECT};
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
        let hwnd = HWND(self.hwnd as *mut core::ffi::c_void);
        let mut rect = RECT::default();
        // SAFETY: `hwnd` is this window's own handle.
        if unsafe { GetWindowRect(hwnd, &mut rect) }.is_ok() {
            let w = (rect.right - rect.left).max(0) as u32;
            let h = (rect.bottom - rect.top).max(0) as u32;
            return (w.max(1), h.max(1));
        }
        (1, 1)
    }

    /// Reparent onto the WorkerW behind the desktop icons.
    pub fn attach_desktop(&self) -> Result<(), Error> {
        parent_under_desktop(self.hwnd)
    }

    /// Move and resize without activating the window.
    ///
    /// Coordinates are virtual-screen pixels and are translated to parent client
    /// space when the window is reparented under `WorkerW`.
    #[allow(unsafe_code)]
    pub fn move_to(&self, x: i32, y: i32, width: u32, height: u32) -> Result<(), Error> {
        use windows::Win32::Foundation::{HWND, RECT};
        use windows::Win32::UI::WindowsAndMessaging::{
            GetParent, GetWindowRect, SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER,
        };

        let hwnd = HWND(self.hwnd as *mut core::ffi::c_void);
        let mut target_x = x;
        let mut target_y = y;
        // SAFETY: `hwnd` is alive on this thread. If `GetParent` returns a
        // parent WorkerW, `GetWindowRect` gives its virtual-screen origin so
        // `SetWindowPos` places the child on the intended monitor.
        if let Ok(parent) = unsafe { GetParent(hwnd) } {
            if !parent.is_invalid() {
                let mut parent_rect = RECT::default();
                if unsafe { GetWindowRect(parent, &mut parent_rect) }.is_ok() {
                    target_x = x.saturating_sub(parent_rect.left);
                    target_y = y.saturating_sub(parent_rect.top);
                }
            }
        }
        // SAFETY: `hwnd` is the window this value created and has not destroyed.
        // The call runs on the creating thread. SWP_NOZORDER keeps the shell
        // Z order after WorkerW reparenting. The size is at least one pixel.
        unsafe {
            SetWindowPos(
                hwnd,
                HWND(std::ptr::null_mut()),
                target_x,
                target_y,
                width.max(1) as i32,
                height.max(1) as i32,
                SWP_NOZORDER | SWP_NOACTIVATE,
            )
        }
        .map_err(|err| Error::Win32(format!("SetWindowPos failed: {err}")))
    }
}

impl Drop for DesktopWindow {
    fn drop(&mut self) {
        if self.hwnd == 0 {
            return;
        }
        destroy_hwnd(self.hwnd);
        self.hwnd = 0;
    }
}

impl HasDisplayHandle for NativeWindow {
    #[allow(unsafe_code)]
    fn display_handle(&self) -> Result<DisplayHandle<'_>, HandleError> {
        let raw = RawDisplayHandle::Windows(WindowsDisplayHandle::new());
        // SAFETY: a Win32 display handle has no pointer. It stays valid for
        // the process. The caller drops the wgpu surface before DesktopWindow.
        Ok(unsafe { DisplayHandle::borrow_raw(raw) })
    }
}

impl HasWindowHandle for NativeWindow {
    #[allow(unsafe_code)]
    fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
        let Some(hwnd) = NonZeroIsize::new(self.hwnd) else {
            return Err(HandleError::Unavailable);
        };
        let mut handle = Win32WindowHandle::new(hwnd);
        handle.hinstance = NonZeroIsize::new(self.hinstance);
        let raw = RawWindowHandle::Win32(handle);
        // SAFETY: `hwnd` is the window stored in the DesktopWindow that produced
        // this copy. That owner is dropped only after the wgpu surface. The
        // hinstance is the module handle captured at RegisterClassExW, which
        // lives for the process. borrow_raw does not take ownership.
        Ok(unsafe { WindowHandle::borrow_raw(raw) })
    }
}

/// Drain the thread queue. Call this on the thread that created the windows.
#[allow(unsafe_code)]
pub fn pump_messages() -> PumpEvent {
    use windows::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, PeekMessageW, TranslateMessage, MSG, PM_REMOVE,
    };

    // SAFETY: MSG is written by PeekMessageW before it is read. A null HWND
    // drains every window on this thread. PM_REMOVE takes each message out of
    // the queue. TranslateMessage and DispatchMessageW run the window procedure
    // on this same thread, which is the thread that created the windows.
    unsafe {
        let mut message = MSG::default();
        while PeekMessageW(
            std::ptr::addr_of_mut!(message),
            None::<&windows::Win32::Foundation::HWND>,
            0,
            0,
            PM_REMOVE,
        )
        .0 != 0
        {
            let _ = TranslateMessage(std::ptr::addr_of!(message));
            let _ = DispatchMessageW(std::ptr::addr_of!(message));
        }
    }
    pump_pending()
}

/// Consume one pending event. Explorer restart is reported first, but a
/// display change arriving in the same drain stays queued for the next tick
/// instead of being lost.
fn pump_pending() -> PumpEvent {
    // Power events first. Bits: 1 = suspend, 2 = resume. Both queued are
    // delivered suspend first, so nothing is lost in that order.
    match POWER_EVENT.swap(0, Ordering::AcqRel) {
        1 => return PumpEvent::PowerSuspend,
        2 => return PumpEvent::PowerResume,
        3 => {
            POWER_EVENT.fetch_or(2, Ordering::AcqRel);
            return PumpEvent::PowerSuspend;
        }
        _ => {}
    }
    if PENDING_DISPLAY.swap(false, Ordering::Relaxed) {
        return PumpEvent::DisplayChange;
    }
    if EXPLORER_RESTARTED.swap(false, Ordering::Relaxed) {
        PENDING_DISPLAY.store(true, Ordering::Relaxed);
        return PumpEvent::ExplorerRestart;
    }
    if DISPLAY_CHANGED.swap(false, Ordering::Relaxed) {
        return PumpEvent::DisplayChange;
    }
    PumpEvent::None
}

#[allow(unsafe_code)]
fn create_window(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    visible: bool,
) -> Result<DesktopWindow, Error> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{HINSTANCE, HWND};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, HMENU, WINDOW_EX_STYLE, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW, WS_POPUP,
        WS_VISIBLE,
    };

    let instance = register_class()?;
    let (style, ex_style) = if visible {
        (WS_POPUP | WS_VISIBLE, WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE)
    } else {
        (WS_POPUP, WINDOW_EX_STYLE(0))
    };
    // SAFETY: CLASS_NAME is a static null-terminated UTF-16 class registered
    // above. The module handle is the one passed to RegisterClassExW. The
    // parent and menu are null, so the window is a top-level popup. Width and
    // height are at least 1. The HWND is owned by the returned DesktopWindow
    // until DestroyWindow in Drop.
    let hwnd = unsafe {
        CreateWindowExW(
            ex_style,
            PCWSTR(CLASS_NAME.as_ptr()),
            PCWSTR(CLASS_NAME.as_ptr()),
            style,
            x,
            y,
            width as i32,
            height as i32,
            HWND(std::ptr::null_mut()),
            HMENU(std::ptr::null_mut()),
            HINSTANCE(instance as *mut core::ffi::c_void),
            None,
        )
    }
    .map_err(|err| Error::Win32(format!("CreateWindowExW failed: {err}")))?;
    if hwnd.is_invalid() {
        return Err(Error::Win32(
            "CreateWindowExW returned a null HWND".to_owned(),
        ));
    }
    Ok(DesktopWindow {
        hwnd: hwnd.0 as isize,
        hinstance: instance,
    })
}

#[allow(unsafe_code)]
fn register_class() -> Result<isize, Error> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{GetLastError, ERROR_CLASS_ALREADY_EXISTS, HINSTANCE};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        RegisterClassExW, RegisterWindowMessageW, WNDCLASSEXW,
    };

    if let Some(instance) = CLASS_INSTANCE.get() {
        return Ok(*instance);
    }
    const TASKBAR_CREATED: &[u16] = &[
        b'T' as u16,
        b'a' as u16,
        b's' as u16,
        b'k' as u16,
        b'b' as u16,
        b'a' as u16,
        b'r' as u16,
        b'C' as u16,
        b'r' as u16,
        b'e' as u16,
        b'a' as u16,
        b't' as u16,
        b'e' as u16,
        b'd' as u16,
        0,
    ];
    // SAFETY: static null-terminated UTF-16 message name.
    let taskbar_msg = unsafe { RegisterWindowMessageW(PCWSTR(TASKBAR_CREATED.as_ptr())) };
    let _ = TASKBAR_CREATED_MSG.set(taskbar_msg);
    // SAFETY: a null module name returns the HMODULE of the calling executable.
    // That handle stays valid for the process and is not freed here.
    let module = unsafe { GetModuleHandleW(PCWSTR::null()) }
        .map_err(|err| Error::Win32(format!("GetModuleHandleW failed: {err}")))?;
    let instance = HINSTANCE(module.0);
    let class = WNDCLASSEXW {
        cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
        lpfnWndProc: Some(wnd_proc),
        hInstance: instance,
        lpszClassName: PCWSTR(CLASS_NAME.as_ptr()),
        ..WNDCLASSEXW::default()
    };
    // SAFETY: `class` is fully initialized. CLASS_NAME outlives the process.
    // wnd_proc is a static function. RegisterClassExW copies the class name.
    // A zero atom is a failure; ERROR_CLASS_ALREADY_EXISTS means an earlier
    // call in this process already registered IrisWallpaper.
    let atom = unsafe { RegisterClassExW(std::ptr::addr_of!(class)) };
    if atom == 0 {
        let code = unsafe { GetLastError() };
        if code != ERROR_CLASS_ALREADY_EXISTS {
            return Err(Error::Win32(format!(
                "RegisterClassExW failed ({})",
                code.0
            )));
        }
    }
    let bits = instance.0 as isize;
    let _ = CLASS_INSTANCE.set(bits);
    Ok(bits)
}

#[allow(unsafe_code)]
fn destroy_hwnd(hwnd: isize) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::DestroyWindow;

    // SAFETY: `hwnd` was created by CreateWindowExW in this process and this
    // is the last use. The caller has already dropped the wgpu surface that
    // borrowed it. DestroyWindow fails if the window is already gone; that is
    // logged and not propagated because Drop cannot return a Result.
    // WM_DESTROY does not post a quit message.
    let result = unsafe { DestroyWindow(HWND(hwnd as *mut core::ffi::c_void)) };
    if let Err(err) = result {
        tracing::debug!("DestroyWindow: {err}");
    }
}

#[allow(unsafe_code)]
unsafe extern "system" fn wnd_proc(
    hwnd: windows::Win32::Foundation::HWND,
    msg: u32,
    wparam: windows::Win32::Foundation::WPARAM,
    lparam: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::LRESULT {
    use windows::Win32::UI::WindowsAndMessaging::{
        DefWindowProcW, PBT_APMRESUMEAUTOMATIC, PBT_APMSUSPEND, WM_DISPLAYCHANGE, WM_DPICHANGED,
        WM_POWERBROADCAST,
    };

    if msg == WM_DISPLAYCHANGE || msg == WM_DPICHANGED {
        DISPLAY_CHANGED.store(true, Ordering::Relaxed);
    } else if msg == WM_POWERBROADCAST {
        // Suspend and resume arrive as wParam codes. Automatic resume also
        // fires after a critical resume, so it covers both wake paths.
        if wparam.0 as u32 == PBT_APMSUSPEND {
            POWER_EVENT.fetch_or(1, Ordering::AcqRel);
        } else if wparam.0 as u32 == PBT_APMRESUMEAUTOMATIC {
            POWER_EVENT.fetch_or(2, Ordering::AcqRel);
        }
    } else if let Some(&taskbar_msg) = TASKBAR_CREATED_MSG.get() {
        if taskbar_msg != 0 && msg == taskbar_msg {
            EXPLORER_RESTARTED.store(true, Ordering::Relaxed);
        }
    }
    // SAFETY: the system is dispatching `hwnd` on the thread that created it.
    // The parameters are the message from that queue. DefWindowProcW does not
    // destroy the window. WM_DESTROY falls through and does not call
    // PostQuitMessage, so the daemon decides when to exit.
    unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
}
