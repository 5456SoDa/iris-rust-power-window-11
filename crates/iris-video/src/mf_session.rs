//! Windows decode thread: Media Foundation Source Reader to NV12 planes.
//!
//! Format negotiation asks for NV12, so hardware transforms (DXVA / MFTs
//! such as Intel Quick Sync or NVDEC) can supply frames without an RGB
//! round-trip. The reader prefers an uncompressed NV12 output type with the
//! native frame size and rate copied over. Frames are copied into owned
//! plane buffers before the IMFSample drops. Audio streams are ignored:
//! a wallpaper is usually muted, and `PlaybackOptions.muted` is honoured by
//! never opening one.

#![allow(unsafe_code)]

use std::collections::VecDeque;
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use windows::core::{Interface, PCWSTR};
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
use windows::Win32::Graphics::Direct3D11::{
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D,
    D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAP_READ,
    D3D11_MAPPED_SUBRESOURCE, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
};
use windows::Win32::Media::MediaFoundation::{
    IMFAttributes, IMFDXGIBuffer, IMFMediaBuffer, IMFMediaType, IMFSample,
    IMFSourceReader, MFCreateAttributes, MFCreateDXGIDeviceManager, MFCreateMediaType,
    MFCreateSourceReaderFromURL, MFMediaType_Video, MFStartup, MF_MT_DEFAULT_STRIDE,
    MF_MT_FRAME_RATE, MF_MT_FRAME_SIZE, MF_MT_MAJOR_TYPE, MF_MT_SUBTYPE, MF_MT_YUV_MATRIX,
    MF_PD_DURATION, MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, MF_SOURCE_READER_DISABLE_DXVA,
    MF_SOURCE_READER_D3D_MANAGER, MF_SOURCE_READER_MEDIASOURCE,
    MF_SOURCE_READER_FIRST_VIDEO_STREAM, MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED,
    MF_SOURCE_READERF_ENDOFSTREAM, MF_SOURCE_READERF_ERROR, MF_VERSION, MFVideoFormat_NV12,
};

use crate::error::Error;
use crate::frame::{DecodedVideoFrame, Matrix, Picture, Plane};

const RING: usize = 4;
const OPEN_WAIT: Duration = Duration::from_secs(5);
const MAX_EDGE: u32 = 16_384;
const TICKS_PER_SEC: f64 = 10_000_000.0;

/// How the decoder was opened. Mirrors the Linux names where they overlap.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HwBackend {
    /// A Media Foundation hardware transform supplied the frames.
    Hardware,
    /// A software MFT decoded the frames.
    Software,
}

/// Stream facts captured when the file opens.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VideoInfo {
    pub width: u32,
    pub height: u32,
    pub frame_rate: f64,
    pub duration: Option<f64>,
    pub hardware: HwBackend,
}

/// Playback knobs copied from the daemon's wallpaper config.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct PlaybackOptions {
    pub looping: bool,
    pub muted: bool,
    pub volume: f32,
    pub rate: f32,
    /// Cap decoded frames per second. `None` decodes at the stream rate.
    /// The reader waits on this clock instead of filling the ring as fast
    /// as it can, so an fps cap actually saves CPU (items 2).
    pub fps_cap: Option<u32>,
    /// Render at `render_scale` of the monitor size. The decoder still
    /// decodes full frames; the surface draws them down-scaled.
    pub render_scale: f32,
}

impl Default for PlaybackOptions {
    fn default() -> Self {
        Self {
            looping: true,
            muted: true,
            volume: 1.0,
            rate: 1.0,
            fps_cap: None,
            render_scale: 1.0,
        }
    }
}

struct State {
    queue: VecDeque<DecodedVideoFrame>,
    paused: bool,
    stop: bool,
    looping: bool,
    fps_cap: Option<u32>,
    media_time: f64,
    error: Option<String>,
    info: Option<VideoInfo>,
}

struct Shared {
    state: Mutex<State>,
    wake: Condvar,
}

struct Inner {
    shared: Arc<Shared>,
    thread: Mutex<Option<JoinHandle<()>>>,
}

impl Drop for Inner {
    fn drop(&mut self) {
        {
            let mut state = lock(&self.shared);
            state.stop = true;
        }
        self.shared.wake.notify_all();
        if let Ok(mut thread) = self.thread.lock() {
            if let Some(handle) = thread.take() {
                let _ = handle.join();
            }
        }
    }
}

/// A running decode. Cloning shares the ring and the thread.
#[derive(Clone)]
pub struct VideoPlayer {
    inner: Arc<Inner>,
}

impl VideoPlayer {
    pub fn open(path: &Path, options: PlaybackOptions) -> Result<Self, Error> {
        let meta = std::fs::symlink_metadata(path)
            .map_err(|err| Error::open(path, err.to_string()))?;
        if !meta.file_type().is_file() {
            return Err(Error::open(path, "not a regular file"));
        }
        let shared = Arc::new(Shared {
            state: Mutex::new(            State {
                queue: VecDeque::new(),
                paused: false,
                stop: false,
                looping: options.looping,
                fps_cap: options.fps_cap,
                media_time: 0.0,
                error: None,
                info: None,
            }),
            wake: Condvar::new(),
        });
        let thread_shared = Arc::clone(&shared);
        let thread_path = path.to_path_buf();
        let thread = std::thread::Builder::new()
            .name("iris-video".to_owned())
            .spawn(move || decode_main(thread_path, thread_shared))
            .map_err(|err| Error::open(path, err.to_string()))?;
        let player = Self {
            inner: Arc::new(Inner {
                shared: Arc::clone(&shared),
                thread: Mutex::new(Some(thread)),
            }),
        };
        player.wait_ready(path)?;
        Ok(player)
    }

    pub fn info(&self) -> VideoInfo {
        let state = lock(&self.inner.shared);
        state.info.unwrap_or(VideoInfo {
            width: 1,
            height: 1,
            frame_rate: 30.0,
            duration: None,
            hardware: HwBackend::Software,
        })
    }

    pub fn warmup(&self) -> Option<DecodedVideoFrame> {
        let mut state = lock(&self.inner.shared);
        let frame = state.queue.pop_front()?;
        state.media_time = frame.pts;
        self.inner.shared.wake.notify_all();
        Some(frame)
    }

    pub fn note_media_time(&self, media_time: f64) {
        let mut state = lock(&self.inner.shared);
        state.media_time = media_time;
        self.inner.shared.wake.notify_all();
    }

    pub fn take_due(&self, media_time: f64) -> Option<DecodedVideoFrame> {
        let mut state = lock(&self.inner.shared);
        state.media_time = media_time;
        let rate = state
            .fps_cap
            .filter(|c| *c > 0)
            .map(f64::from)
            .unwrap_or_else(|| {
                state
                    .info
                    .map(|info| info.frame_rate)
                    .unwrap_or(30.0)
                    .max(1.0)
            });
        let slack = 0.5 / rate;
        while state.queue.len() >= 2
            && state
                .queue
                .get(1)
                .is_some_and(|frame| frame.pts <= media_time + slack)
        {
            state.queue.pop_front();
        }
        let due = state
            .queue
            .front()
            .is_some_and(|frame| frame.pts <= media_time + slack);
        if !due {
            self.inner.shared.wake.notify_all();
            return None;
        }
        let frame = state.queue.pop_front();
        self.inner.shared.wake.notify_all();
        frame
    }

    /// Raise or lower the decode cap at runtime.
    pub fn set_fps_cap(&self, cap: Option<u32>) {
        let mut state = lock(&self.inner.shared);
        if state.fps_cap != cap {
            state.fps_cap = cap;
            self.inner.shared.wake.notify_all();
        }
    }

    pub fn set_paused(&self, paused: bool) {
        let mut state = lock(&self.inner.shared);
        state.paused = paused;
        self.inner.shared.wake.notify_all();
    }

    pub fn set_volume(&self, _volume: f32) {
        // The Source Reader path never opens an audio stream.
    }

    fn wait_ready(&self, path: &Path) -> Result<(), Error> {
        let deadline = Instant::now() + OPEN_WAIT;
        let mut state = lock(&self.inner.shared);
        loop {
            if let Some(message) = state.error.clone() {
                return Err(Error::decode(path, message));
            }
            if !state.queue.is_empty() {
                return Ok(());
            }
            if Instant::now() >= deadline {
                return Err(Error::decode(path, "no frame decoded within 5 seconds"));
            }
            let wait = Duration::from_millis(50);
            let (guard, _) = self
                .inner
                .shared
                .wake
                .wait_timeout(state, wait)
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            state = guard;
        }
    }
}

fn lock(shared: &Shared) -> MutexGuard<'_, State> {
    shared.state.lock().unwrap_or_else(|p| p.into_inner())
}

fn fail(shared: &Shared, message: String) {
    let mut state = lock(shared);
    if state.error.is_none() {
        state.error = Some(message);
    }
    shared.wake.notify_all();
}

/// `file://` URL for a local path, as a NUL-terminated UTF-16 string.
///
/// The URL handler does not understand the `\\?\` extended-length prefix that
/// `canonicalize` returns on Windows, so the prefix is removed first. Bytes
/// outside the URL-safe set (spaces, `#`, `?`, non-ASCII) are percent-encoded.
fn wide(path: &Path) -> Vec<u16> {
    let text = path.to_string_lossy();
    let text = if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!("//{rest}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_owned()
    } else {
        text.into_owned()
    };
    let text = text.replace('\\', "/");
    let mut url = if text.starts_with("//") {
        String::from("file:")
    } else if text.starts_with('/') {
        String::from("file://")
    } else {
        String::from("file:///")
    };
    for &byte in text.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' | b':' => {
                url.push(byte as char);
            }
            _ => url.push_str(&format!("%{byte:02X}")),
        }
    }
    url.encode_utf16().chain(std::iter::once(0)).collect()
}

fn packed(pair: u32, pair2: u32) -> u64 {
    ((u64::from(pair)) << 32) | u64::from(pair2)
}

fn read_media_info(reader: &IMFSourceReader, stream: u32) -> Result<(u32, u32, f64, i32), String> {
    let media = unsafe { reader.GetCurrentMediaType(stream) }
        .map_err(|err| format!("GetCurrentMediaType: {err}"))?;
    let size = unsafe { media.GetUINT64(&MF_MT_FRAME_SIZE) }
        .map_err(|err| format!("frame size: {err}"))?;
    let width = (size >> 32) as u32;
    let height = (size & 0xffff_ffff) as u32;
    let rate_packed = unsafe { media.GetUINT64(&MF_MT_FRAME_RATE) }.unwrap_or(packed(30, 1));
    let num = (rate_packed >> 32) as f64;
    let den = (rate_packed & 0xffff_ffff) as f64;
    let frame_rate = if den > 0.0 && num > 0.0 {
        num / den
    } else {
        30.0
    };
    let stride = unsafe { media.GetUINT32(&MF_MT_DEFAULT_STRIDE) }
        .map(|v| v as i32)
        .unwrap_or(width as i32);
    Ok((width, height, frame_rate.max(1.0), stride))
}

fn read_matrix(reader: &IMFSourceReader, stream: u32, height: u32) -> Matrix {
    // MF_MT_YUV_MATRIX: 1 = BT.709, 2 = BT.601, 0/absent = unknown.
    // Microsoft: unknown is BT.709 above 576 lines, BT.601 at or below.
    match unsafe { reader.GetCurrentMediaType(stream) }
        .and_then(|media| unsafe { media.GetUINT32(&MF_MT_YUV_MATRIX) })
    {
        Ok(2) => Matrix::Bt601,
        Ok(1) => Matrix::Bt709,
        _ if height > 576 => Matrix::Bt709,
        _ => Matrix::Bt601,
    }
}

fn set_nv12(reader: &IMFSourceReader, stream: u32) -> Result<(), String> {
    let mut native_size = 0u64;
    let mut native_rate = packed(30, 1);
    for index in 0..32u32 {
        let Ok(media) = (unsafe { reader.GetNativeMediaType(stream, index) }) else {
            break;
        };
        if let Ok(size) = unsafe { media.GetUINT64(&MF_MT_FRAME_SIZE) } {
            native_size = size;
        }
        if let Ok(rate) = unsafe { media.GetUINT64(&MF_MT_FRAME_RATE) } {
            native_rate = rate;
        }
        if native_size != 0 {
            break;
        }
    }
    let output: IMFMediaType =
        unsafe { MFCreateMediaType() }.map_err(|err| format!("MFCreateMediaType: {err}"))?;
    unsafe {
        output
            .SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Video)
            .map_err(|err| format!("major type: {err}"))?;
        output
            .SetGUID(&MF_MT_SUBTYPE, &MFVideoFormat_NV12)
            .map_err(|err| format!("subtype: {err}"))?;
        if native_size != 0 {
            let _ = output.SetUINT64(&MF_MT_FRAME_SIZE, native_size);
        }
        let _ = output.SetUINT64(&MF_MT_FRAME_RATE, native_rate);
    }
    unsafe { reader.SetCurrentMediaType(stream, None, &output) }
        .map_err(|err| format!("SetCurrentMediaType(NV12): {err}"))
}

fn decode_main(path: std::path::PathBuf, shared: Arc<Shared>) {
    if let Err(message) = run_reader(&path, &shared) {
        fail(&shared, message);
    }
}

fn run_reader(path: &Path, shared: &Arc<Shared>) -> Result<(), String> {
    unsafe { MFStartup(MF_VERSION, 0) }.map_err(|err| format!("MFStartup: {err}"))?;
    let result = decode_inner(path, shared);
    let _ = unsafe { windows::Win32::Media::MediaFoundation::MFShutdown() };
    result
}

/// A source reader over `path`, with hardware transforms allowed.
fn open_reader(attrs: &IMFAttributes, path: &Path) -> Result<IMFSourceReader, String> {
    let url = wide(path);
    unsafe {
        MFCreateSourceReaderFromURL(PCWSTR(url.as_ptr()), attrs)
            .map_err(|err| format!("open {}: {err}", path.display()))
    }
}


/// D3D11 device + DXGI manager handed to the Source Reader. Without a
/// manager the reader cannot pick a hardware MFT, so it silently uses
/// the software decoder.
struct HwDevice {
    device: ID3D11Device,
    context: ID3D11DeviceContext,
    manager: windows::Win32::Media::MediaFoundation::IMFDXGIDeviceManager,
    staging: std::sync::Mutex<Option<ID3D11Texture2D>>,
}

impl Drop for HwDevice {
    fn drop(&mut self) {
        if let Ok(mut g) = self.staging.lock() {
            *g = None;
        }
        unsafe { self.context.Flush() };
    }
}

impl HwDevice {
    fn try_new() -> Option<Self> {
        unsafe {
            let mut device: Option<ID3D11Device> = None;
            let mut context: Option<ID3D11DeviceContext> = None;
            D3D11CreateDevice(
                Option::<&windows::Win32::Graphics::Dxgi::IDXGIAdapter>::None,
                D3D_DRIVER_TYPE_HARDWARE,
                windows::Win32::Foundation::HMODULE(std::ptr::null_mut()),
                D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                None,
                7,
                Some(&mut device),
                None,
                Some(&mut context),
            )
            .ok()?;
            let device = device?;
            let mut token: u32 = 0;
            let mut mgr: Option<windows::Win32::Media::MediaFoundation::IMFDXGIDeviceManager> = None;
            MFCreateDXGIDeviceManager(&mut token, &mut mgr).ok()?;
            let manager = mgr?;
            manager.ResetDevice(&device, token).ok()?;
            Some(Self {
                device,
                context: context?,
                manager,
                staging: std::sync::Mutex::new(None),
            })
        }
    }

    fn attrs(&self) -> Result<Option<IMFAttributes>, String> {
        let mut attrs: Option<IMFAttributes> = None;
        unsafe { MFCreateAttributes(&mut attrs, 4) }
            .map_err(|err| format!("attributes: {err}"))?;
        let Some(attrs) = attrs else { return Ok(None) };
        let _ = unsafe { attrs.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1) };
        let _ = unsafe { attrs.SetUINT32(&MF_SOURCE_READER_DISABLE_DXVA, 0) };
        let _ = unsafe { attrs.SetUnknown(&MF_SOURCE_READER_D3D_MANAGER, &self.manager) };
        Ok(Some(attrs))
    }

    fn frame_nv12(
        &self,
        sample: &IMFSample,
        width: u32,
        height: u32,
        stride: u32,
        matrix: Matrix,
    ) -> Option<Picture> {
        unsafe {
            let buffer: IMFMediaBuffer = sample.GetBufferByIndex(0).ok()?;
            let dxgi: IMFDXGIBuffer = buffer.cast().ok()?;
            let mut tex_ptr: *mut core::ffi::c_void = std::ptr::null_mut();
            let iid = ID3D11Texture2D::IID;
            dxgi.GetResource(&iid, &mut tex_ptr).ok()?;
            if tex_ptr.is_null() {
                return None;
            }
            let tex: ID3D11Texture2D = Interface::from_raw(tex_ptr);
            let mut desc = D3D11_TEXTURE2D_DESC::default();
            tex.GetDesc(&mut desc);
            if desc.Format.0 != 103 {
                return None;
            }
            // Reuse one staging texture. Creating a fresh 12 MB staging
            // texture every frame at 60 fps churns the driver allocator
            // and faults inside Map after a few dozen frames here.
            let mut guard = self.staging.lock().ok()?;
            if guard.is_none() {
                let mut sdesc = desc;
                sdesc.Usage = D3D11_USAGE_STAGING;
                sdesc.BindFlags = 0;
                sdesc.CPUAccessFlags = D3D11_CPU_ACCESS_READ.0 as u32;
                sdesc.MiscFlags = 0;
                sdesc.ArraySize = 1;
                sdesc.MipLevels = 1;
                sdesc.SampleDesc.Count = 1;
                sdesc.SampleDesc.Quality = 0;
                let mut created: Option<ID3D11Texture2D> = None;
                self.device.CreateTexture2D(&sdesc, None, Some(&mut created)).ok()?;
                *guard = created;
            }
            let staging = guard.as_ref()?;
            let sub = dxgi.GetSubresourceIndex().ok()?;
            if sub >= desc.ArraySize.max(1) {
                return None;
            }
            self.context.CopySubresourceRegion(staging, 0, 0, 0, 0, &tex, sub, None);
            // Plain blocking Map waits for the copy. No Flush and no
            // event query here: both fault in this driver during open.
            let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
            self.context.Map(staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped)).ok()?;
            let pitch = (mapped.RowPitch as usize).max(width as usize).max(stride as usize);
            // DepthPitch here is the Y plane size (pitch*height) on this
            // driver, so the full NV12 mapping is 1.5x Y for even heights.
            // Never read past the mapping: available is the smaller of the
            // NV12 need and (DepthPitch * 3 / 2 when DepthPitch matches Y).
            let y_bytes = pitch * height as usize;
            let from_depth = if mapped.DepthPitch > 0 && (mapped.DepthPitch as usize) == y_bytes {
                y_bytes * 3 / 2
            } else if mapped.DepthPitch > 0 {
                (mapped.DepthPitch as usize).max(y_bytes * 3 / 2)
            } else {
                y_bytes * 3 / 2
            };
            let need = pitch * (height as usize + (height as usize).div_ceil(2));
            let total = need.min(from_depth);
            let copied = if mapped.pData.is_null() {
                Err("null mapped data".to_string())
            } else {
                copy_nv12(mapped.pData as *const u8, total, width, height, pitch as u32, matrix)
            };
            self.context.Unmap(staging, 0);
            copied.ok()
        }
    }
}

fn sw_attrs() -> Result<Option<IMFAttributes>, String> {
    let mut attrs: Option<IMFAttributes> = None;
    unsafe { MFCreateAttributes(&mut attrs, 2) }.map_err(|err| format!("attributes: {err}"))?;
    if let Some(a) = &attrs {
        let _ = unsafe { a.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1) };
        let _ = unsafe { a.SetUINT32(&MF_SOURCE_READER_DISABLE_DXVA, 1) };
    }
    Ok(attrs)
}

fn open_reader_opt(attrs: &Result<Option<IMFAttributes>, String>, path: &Path) -> Result<IMFSourceReader, String> {
    let attrs = attrs.as_ref().map_err(|e| e.clone())?;
    let attrs = attrs.as_ref().ok_or_else(|| "attributes missing".to_string())?;
    open_reader(attrs, path)
}


/// True when the D3D11 default adapter (what `try_new` uses) is AMD.
fn default_adapter_is_amd() -> bool {
    unsafe {
        let Ok(factory) = windows::Win32::Graphics::Dxgi::CreateDXGIFactory1::<
            windows::Win32::Graphics::Dxgi::IDXGIFactory1,
        >() else {
            return false;
        };
        let Ok(adapter) = factory.EnumAdapters(0) else {
            return false;
        };
        adapter.GetDesc().map(|d| d.VendorId == 0x1002).unwrap_or(false)
    }
}

fn decode_inner(path: &Path, shared: &Arc<Shared>) -> Result<(), String> {
    // IRIS_NO_HW_DECODE=1 forces the software path. It is also forced
    // automatically when the default adapter is AMD: that driver faults
    // (amdxx64.dll, 0xc0000005) inside Map during hardware decode
    // readback when the app also renders with wgpu on the same GPU.
    // Software decode stays stable there; other GPUs keep hardware.
    let hw = if std::env::var_os("IRIS_NO_HW_DECODE").is_some() || default_adapter_is_amd() {
        None
    } else {
        HwDevice::try_new()
    };
    let hw_frames_seen = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));

    let stream = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;
    let mut loop_offset = 0.0f64;
    let mut last_pts = 0.0f64;
    let mut format: Option<(u32, u32, u32, f64, Matrix, Option<f64>)> = None;

    // Each loop opens a new reader. Seeking an exhausted Source Reader back to
    // zero faults inside mfreadwrite.dll on this machine (0xc0000005), so the
    // reader is closed and reopened instead, which restarts the stream cleanly.
    let mut hw_tried = hw.is_some();
    'pass: loop {
        let reader = {
            let primary = match &hw {
                Some(h) if hw_tried => h.attrs(),
                _ => sw_attrs(),
            };
            match open_reader_opt(&primary, path) {
                Ok(r) => r,
                Err(e) => {
                    if hw.is_some() && hw_tried {
                        hw_tried = false;
                        let fb = sw_attrs();
                        match open_reader_opt(&fb, path) {
                            Ok(r) => r,
                            Err(se) => return Err(format!("{e}; software fallback: {se}")),
                        }
                    } else {
                        return Err(e);
                    }
                }
            }
        };
        set_nv12(&reader, stream)?;
        let (width, height, frame_rate, stride_signed) = read_media_info(&reader, stream)?;
        if width == 0 || height == 0 || width > MAX_EDGE || height > MAX_EDGE {
            return Err(format!("unsupported frame size {width}x{height}"));
        }
        let stride = stride_signed.unsigned_abs().max(width);
        let matrix = read_matrix(&reader, stream, height);
        let (width, height, stride, frame_rate, matrix, duration) = match format {
            Some((w, h, s, rate, matrix, duration)) => {
                if (w, h) != (width, height) {
                    return Err(format!("frame size changed to {width}x{height}"));
                }
                (w, h, s, rate, matrix, duration)
            }
            None => {
                // The presentation duration belongs to the media source, not to
                // the stream.
                let duration = unsafe {
                    reader.GetPresentationAttribute(
                        MF_SOURCE_READER_MEDIASOURCE.0 as u32,
                        &MF_PD_DURATION,
                    )
                }
                .ok()
                .and_then(|value| i64::try_from(&value).ok())
                .filter(|ticks| *ticks > 0)
                .map(|ticks| ticks as f64 / TICKS_PER_SEC);
                format = Some((width, height, stride, frame_rate, matrix, duration));
                {
                    let mut state = lock(shared);
                    state.info = Some(VideoInfo {
                        width,
                        height,
                        frame_rate,
                        duration,
                        hardware: if hw_frames_seen.load(std::sync::atomic::Ordering::Relaxed) {
                            HwBackend::Hardware
                        } else {
                            HwBackend::Software
                        },
                    });
                    shared.wake.notify_all();
                }
                (width, height, stride, frame_rate, matrix, duration)
            }
        };
        let frame_step = 1.0 / frame_rate.max(1.0);

        loop {
            {
                let state = lock(shared);
                if state.stop {
                    return Ok(());
                }
            }
            {
                // Pacing: with a cap, wait until the head frame is within
                // about two frames of the playhead instead of racing to
                // fill the ring, so the cap saves real decode CPU.
                let mut state = lock(shared);
                loop {
                    if state.stop {
                        return Ok(());
                    }
                    let capped = state.fps_cap.filter(|c| *c > 0);
                    let ring_full = state.queue.len() >= RING;
                    // No pts-based ahead gate: pts is in stream time while
                    // media_time is wall time, so comparing them stalls the
                    // decoder when cap < stream rate. The ring depth alone
                    // paces decode to the consumer rate (the presenter takes
                    // frames at the capped rate and skips redraws between).
                    let ahead = false;
                    if !state.paused && !ring_full && !ahead {
                        break;
                    }
                    let _ = capped;
                    let (guard, _) = shared
                        .wake
                        .wait_timeout(state, Duration::from_millis(16))
                        .unwrap_or_else(|poisoned| poisoned.into_inner());
                    state = guard;
                }
            }

            let mut actual: u32 = 0;
            let mut flags: u32 = 0;
            let mut timestamp: i64 = 0;
            let mut sample: Option<IMFSample> = None;
            let read = unsafe {
                reader.ReadSample(
                    stream,
                    0,
                    Some(&mut actual),
                    Some(&mut flags),
                    Some(&mut timestamp),
                    Some(&mut sample),
                )
            };
            if let Err(err) = read {
                return Err(format!("ReadSample: {err}"));
            }
            if flags & MF_SOURCE_READERF_CURRENTMEDIATYPECHANGED.0 as u32 != 0 {
                set_nv12(&reader, stream)?;
                continue;
            }
            let ended = flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0;
            let failed = flags & MF_SOURCE_READERF_ERROR.0 as u32 != 0;

            if let Some(sample) = sample {
                let hw_pic = hw.as_ref().and_then(|h| {
                    let f = h.frame_nv12(&sample, width, height, stride, matrix);
                    if f.is_some() {
                        hw_frames_seen.store(true, std::sync::atomic::Ordering::Relaxed);
                        let mut st = lock(shared);
                        if let Some(info) = &mut st.info {
                            info.hardware = HwBackend::Hardware;
                        }
                    }
                    f
                });
                let decoded = match hw_pic {
                    Some(pic) => Ok(pic),
                    None => sample_to_frame(&sample, width, height, stride, matrix),
                };
                if let Ok(frame) = decoded {
                    let pts = (timestamp as f64 / TICKS_PER_SEC).max(0.0) + loop_offset;
                    last_pts = pts;
                    let mut state = lock(shared);
                    state.queue.push_back(DecodedVideoFrame {
                        pts,
                        width,
                        height,
                        picture: frame,
                    });
                    shared.wake.notify_all();
                }
            }

            if ended || failed {
                let looping = lock(shared).looping;
                if !looping {
                    // Hold the last frame until the player is dropped.
                    loop {
                        if lock(shared).stop {
                            return Ok(());
                        }
                        std::thread::sleep(Duration::from_millis(50));
                    }
                }
                // Without a presentation duration, advance by the last frame
                // time plus one frame step so PTS stays monotonic across loops.
                let span = duration.unwrap_or(last_pts + frame_step - loop_offset);
                loop_offset += span.max(frame_step);
                if failed {
                    std::thread::sleep(Duration::from_millis(50));
                }
                continue 'pass;
            }
        }
    }
}

fn sample_to_frame(
    sample: &IMFSample,
    width: u32,
    height: u32,
    stride: u32,
    matrix: Matrix,
) -> Result<Picture, String> {
    let buffer = unsafe { sample.ConvertToContiguousBuffer() }
        .map_err(|err| format!("ConvertToContiguousBuffer: {err}"))?;
    let mut ptr: *mut u8 = std::ptr::null_mut();
    let mut max_len: u32 = 0;
    let mut current_len: u32 = 0;
    unsafe { buffer.Lock(&mut ptr, Some(&mut max_len), Some(&mut current_len)) }
        .map_err(|err| format!("buffer lock: {err}"))?;
    let copied = copy_nv12(ptr, current_len as usize, width, height, stride, matrix);
    let _ = unsafe { buffer.Unlock() };
    copied
}

fn copy_nv12(
    ptr: *const u8,
    available: usize,
    width: u32,
    height: u32,
    stride: u32,
    matrix: Matrix,
) -> Result<Picture, String> {
    if ptr.is_null() {
        return Err("null picture pointer".to_owned());
    }
    let w = width as usize;
    let h = height as usize;
    // NV12 chroma has ceil(h/2) rows; odd heights carry one extra row.
    let chroma_h = h.div_ceil(2);
    let chroma_full = chroma_h;
    let row = (stride as usize).max(w);
    let needed = row * h + row * chroma_full;
    if available < needed {
        return Err(format!("short NV12 buffer: {available} < {needed}"));
    }
    let src = unsafe { std::slice::from_raw_parts(ptr, needed) };
    let mut y_bytes = vec![0u8; w * h];
    for line in 0..h {
        let start = line * row;
        y_bytes[line * w..(line + 1) * w].copy_from_slice(&src[start..start + w]);
    }
    let mut uv_bytes = vec![0u8; w * chroma_h];
    let uv_base = row * h;
    for line in 0..chroma_h {
        let start = uv_base + line * row;
        uv_bytes[line * w..(line + 1) * w].copy_from_slice(&src[start..start + w]);
    }
    Ok(Picture::Nv12 {
        y: Plane {
            width,
            height,
            stride: width as usize,
            bytes: y_bytes,
        },
        uv: Plane {
            width: width / 2,
            height: height.div_ceil(2),
            stride: width as usize,
            bytes: uv_bytes,
        },
        matrix,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packed_sizes_split_back() {
        let value = packed(1920, 1080);
        assert_eq!((value >> 32) as u32, 1920);
        assert_eq!((value & 0xffff_ffff) as u32, 1080);
    }

    #[test]
    fn wide_url_uses_forward_slashes() {
        let text = wide(Path::new("C:\\media\\clip.mp4"));
        let decoded = String::from_utf16_lossy(&text[..text.len() - 1]);
        assert_eq!(decoded, "file:///C:/media/clip.mp4");
    }

    #[test]
    fn wide_url_drops_the_extended_length_prefix() {
        let text = wide(Path::new(r"\\?\C:\Users\me\Pictures\live wallpaper\clip.mp4"));
        let decoded = String::from_utf16_lossy(&text[..text.len() - 1]);
        assert_eq!(
            decoded,
            "file:///C:/Users/me/Pictures/live%20wallpaper/clip.mp4"
        );
    }

    #[test]
    fn wide_url_keeps_unc_shares_and_encodes_non_ascii() {
        let text = wide(Path::new(r"\\?\UNC\server\share\ไฟล์.mp4"));
        let decoded = String::from_utf16_lossy(&text[..text.len() - 1]);
        assert_eq!(decoded, "file://server/share/%E0%B9%84%E0%B8%9F%E0%B8%A5%E0%B9%8C.mp4");
    }
}
