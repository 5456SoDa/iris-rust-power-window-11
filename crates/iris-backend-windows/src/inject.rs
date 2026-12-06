//! Desktop WorkerW selection.
//!
//! `0x052C` asks Explorer to split the desktop into an icon host and a
//! wallpaper host. The wallpaper host is the next top-level `WorkerW` after
//! the window that owns `SHELLDLL_DefView`. [`target_workerw`] is that rule
//! with no Win32 calls. The FFI wrapper feeds it the `EnumWindows` list.

use crate::Error;

/// One top-level window in `EnumWindows` order, front to back.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TopLevelWindow {
    /// Platform handle bits. Tests use small integers.
    pub id: u64,
    /// Window class, such as `Progman` or `WorkerW`.
    pub class_name: String,
    /// True when a child of this window is `SHELLDLL_DefView`.
    pub contains_defview: bool,
}

/// The WorkerW that sits immediately behind the desktop icons.
///
/// `windows` is front-to-back. The search starts after the window that
/// contains `SHELLDLL_DefView`, which may be `Progman` or a `WorkerW`. The
/// first later `WorkerW` is the canvas. A missing canvas is an error.
pub fn target_workerw(windows: &[TopLevelWindow]) -> Result<u64, Error> {
    let mut past_icons = false;
    for window in windows {
        if past_icons && window.class_name == "WorkerW" {
            return Ok(window.id);
        }
        if window.contains_defview {
            past_icons = true;
        }
    }
    Err(Error::Desktop(
        "WorkerW beneath the desktop icons was not found".to_owned(),
    ))
}

/// Windows 11 24H2+ hosts `SHELLDLL_DefView` and the background `WorkerW`
/// directly as children of `Progman`. Pick the first `WorkerW` child after
/// `SHELLDLL_DefView` (or any `WorkerW` child when `SHELLDLL_DefView` is absent).
pub fn target_child_workerw(children: &[TopLevelWindow]) -> Option<u64> {
    let mut past_defview = false;
    let mut fallback = None;
    for child in children {
        if child.class_name == "WorkerW" {
            if past_defview {
                return Some(child.id);
            }
            if fallback.is_none() {
                fallback = Some(child.id);
            }
        }
        if child.class_name == "SHELLDLL_DefView" || child.contains_defview {
            past_defview = true;
        }
    }
    fallback
}

/// Reparent `hwnd` onto the WorkerW behind the desktop icons.
///
/// The web runtime passes the wry child window here. The injection is the
/// same [`parent_under_desktop`] path the GPU window uses.
#[cfg(windows)]
pub fn embed_window(hwnd: isize) -> Result<(), Error> {
    parent_under_desktop(hwnd)
}

/// Reparent `child` onto the WorkerW behind the desktop icons and adjust its
/// position from virtual-screen coordinates into WorkerW client space.
///
/// A custom shell that never creates that WorkerW returns [`Error::Desktop`].
#[cfg(windows)]
#[allow(unsafe_code)]
pub fn parent_under_desktop(child: isize) -> Result<(), Error> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, GetWindowRect, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow,
        GWL_STYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        SW_SHOWNA, WS_CHILD, WS_POPUP,
    };

    let parent = find_wallpaper_workerw()?;
    let child_hwnd = HWND(child as *mut core::ffi::c_void);
    let parent_hwnd = HWND(parent as *mut core::ffi::c_void);
    let mut child_rect = RECT::default();
    let mut parent_rect = RECT::default();
    // SAFETY: `child_hwnd` is an HWND created by this process; `parent_hwnd`
    // is the WorkerW returned by `find_wallpaper_workerw`. `GetWindowRect`
    // writes local stack RECTs before `SetParent` changes coordinate spaces.
    let have_child = unsafe { GetWindowRect(child_hwnd, &mut child_rect) }.is_ok();
    let have_parent = unsafe { GetWindowRect(parent_hwnd, &mut parent_rect) }.is_ok();

    // SAFETY: `parent_hwnd` is a live WorkerW shell window; ensure it is shown
    // without activation so child surfaces inside it remain visible.
    let _ = unsafe { ShowWindow(parent_hwnd, SW_SHOWNA) };

    // SAFETY: Win32 requires clearing WS_POPUP and setting WS_CHILD when
    // reparenting a top-level popup under a desktop WorkerW host.
    let style = unsafe { GetWindowLongPtrW(child_hwnd, GWL_STYLE) };
    let child_style = (style & !(WS_POPUP.0 as isize)) | (WS_CHILD.0 as isize);
    let _ = unsafe { SetWindowLongPtrW(child_hwnd, GWL_STYLE, child_style) };

    // SAFETY: `child_hwnd` and `parent_hwnd` are live HWNDs; SetParent does
    // not free either window. The caller drops the wgpu surface before the
    // child HWND is destroyed.
    unsafe { SetParent(child_hwnd, parent_hwnd) }
        .map(|_| ())
        .map_err(|err| Error::Win32(format!("SetParent failed: {err}")))?;
    if have_child && have_parent {
        let local_x = child_rect.left.saturating_sub(parent_rect.left);
        let local_y = child_rect.top.saturating_sub(parent_rect.top);
        let _ = unsafe {
            SetWindowPos(
                child_hwnd,
                HWND(std::ptr::null_mut()),
                local_x,
                local_y,
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            )
        };
    } else {
        let _ = unsafe {
            SetWindowPos(
                child_hwnd,
                HWND(std::ptr::null_mut()),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            )
        };
    }
    Ok(())
}

#[cfg(windows)]
#[allow(unsafe_code)]
fn find_wallpaper_workerw() -> Result<isize, Error> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, EnumWindows, FindWindowW, SendMessageTimeoutW, SMTO_NORMAL,
    };

    const PROGMAN: &[u16] = &[
        b'P' as u16,
        b'r' as u16,
        b'o' as u16,
        b'g' as u16,
        b'm' as u16,
        b'a' as u16,
        b'n' as u16,
        0,
    ];

    // SAFETY: PROGMAN points at a null-terminated static UTF-16 class name.
    // The window-name pointer is null, which asks for any title. The returned
    // HWND is a top-level shell window, not owned by this process, and is only
    // used as a message target for the rest of this function.
    let progman = unsafe { FindWindowW(PCWSTR(PROGMAN.as_ptr()), PCWSTR::null()) }
        .map_err(|err| Error::Desktop(format!("Progman window was not found: {err}")))?;
    let mut raw_result = 0usize;
    // SAFETY: progman is the HWND just returned. 0x052C is the undocumented
    // shell message that separates the icon host from the wallpaper host.
    let sent: LRESULT = unsafe {
        SendMessageTimeoutW(
            progman,
            0x052C,
            WPARAM(0x000D),
            LPARAM(0x0001),
            SMTO_NORMAL,
            1_000,
            Some(&mut raw_result),
        )
    };
    if sent.0 == 0 {
        let _ = unsafe {
            SendMessageTimeoutW(
                progman,
                0x052C,
                WPARAM(0),
                LPARAM(0),
                SMTO_NORMAL,
                1_000,
                Some(&mut raw_result),
            )
        };
    }

    let mut found = Vec::new();
    let pointer = &mut found as *mut Vec<TopLevelWindow> as isize;
    // SAFETY: `pointer` addresses `found`, which stays on this stack until
    // EnumWindows returns. The callback only appends to that vec.
    let enumerated = unsafe { EnumWindows(Some(on_window), LPARAM(pointer)) };
    if let Err(err) = enumerated {
        return Err(Error::Win32(format!("EnumWindows failed: {err}")));
    }
    if let Ok(id) = target_workerw(&found) {
        return Ok(id as isize);
    }

    // Windows 11 24H2+: WorkerW and SHELLDLL_DefView are children of Progman.
    let mut children = Vec::new();
    let child_ptr = &mut children as *mut Vec<TopLevelWindow> as isize;
    // SAFETY: `progman` is live and `children` stays on this stack until
    // EnumChildWindows returns.
    let _ = unsafe { EnumChildWindows(progman, Some(on_window), LPARAM(child_ptr)) };
    if let Some(id) = target_child_workerw(&children) {
        return Ok(id as isize);
    }

    Err(Error::Desktop(
        "WorkerW beneath the desktop icons was not found".to_owned(),
    ))
}

#[cfg(windows)]
#[allow(unsafe_code)]
unsafe extern "system" fn on_window(
    hwnd: windows::Win32::Foundation::HWND,
    data: windows::Win32::Foundation::LPARAM,
) -> windows::Win32::Foundation::BOOL {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{HWND, TRUE};
    use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, GetClassNameW};

    const DEFVIEW: &[u16] = &[
        b'S' as u16,
        b'H' as u16,
        b'E' as u16,
        b'L' as u16,
        b'L' as u16,
        b'D' as u16,
        b'L' as u16,
        b'L' as u16,
        b'_' as u16,
        b'D' as u16,
        b'e' as u16,
        b'f' as u16,
        b'V' as u16,
        b'i' as u16,
        b'e' as u16,
        b'w' as u16,
        0,
    ];

    if hwnd.is_invalid() || data.0 == 0 {
        return TRUE;
    }
    // SAFETY: `data` is the pointer passed to EnumWindows and the vec is still
    // on the caller's stack. This callback runs on that same thread before
    // EnumWindows returns, so the pointer is not used after the vec moves.
    let list = unsafe { &mut *(data.0 as *mut Vec<TopLevelWindow>) };
    let mut class_buf = [0u16; 256];
    // SAFETY: hwnd is the window EnumWindows is visiting. class_buf is a
    // writable 256-unit buffer. GetClassNameW writes a null-terminated name
    // and returns the length without the null.
    let length = unsafe { GetClassNameW(hwnd, &mut class_buf) };
    let class_name = if length > 0 {
        let end = usize::try_from(length).unwrap_or(0).min(class_buf.len());
        String::from_utf16_lossy(&class_buf[..end])
    } else {
        String::new()
    };
    // SAFETY: hwnd is still the window being enumerated. DEFVIEW is a static
    // null-terminated class name. A null child-after and a null title ask for
    // the first child of that class. An error result means the child is absent.
    let contains_defview = unsafe {
        FindWindowExW(
            hwnd,
            HWND(std::ptr::null_mut()),
            PCWSTR(DEFVIEW.as_ptr()),
            PCWSTR::null(),
        )
    }
    .is_ok();
    list.push(TopLevelWindow {
        id: hwnd.0 as usize as u64,
        class_name,
        contains_defview,
    });
    TRUE
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn worker_after_the_icon_host_is_the_canvas() {
        let windows = vec![
            TopLevelWindow {
                id: 1,
                class_name: "Progman".to_owned(),
                contains_defview: false,
            },
            TopLevelWindow {
                id: 2,
                class_name: "WorkerW".to_owned(),
                contains_defview: true,
            },
            TopLevelWindow {
                id: 3,
                class_name: "WorkerW".to_owned(),
                contains_defview: false,
            },
        ];
        assert_eq!(target_workerw(&windows).expect("canvas").to_string(), "3");
    }

    #[test]
    fn progman_icon_host_selects_the_following_worker() {
        let windows = vec![
            TopLevelWindow {
                id: 7,
                class_name: "Progman".to_owned(),
                contains_defview: true,
            },
            TopLevelWindow {
                id: 8,
                class_name: "WorkerW".to_owned(),
                contains_defview: false,
            },
        ];
        assert_eq!(target_workerw(&windows).expect("canvas"), 8);
    }

    #[test]
    fn a_missing_worker_is_an_error() {
        let windows = vec![TopLevelWindow {
            id: 2,
            class_name: "WorkerW".to_owned(),
            contains_defview: true,
        }];
        let err = target_workerw(&windows).expect_err("no canvas");
        let text = err.to_string();
        assert!(text.contains("WorkerW"), "{text}");
    }

    #[test]
    fn win11_24h2_progman_child_workerw_is_selected() {
        let children = vec![
            TopLevelWindow {
                id: 10,
                class_name: "SHELLDLL_DefView".to_owned(),
                contains_defview: false,
            },
            TopLevelWindow {
                id: 11,
                class_name: "WorkerW".to_owned(),
                contains_defview: false,
            },
        ];
        assert_eq!(target_child_workerw(&children), Some(11));
    }
}
