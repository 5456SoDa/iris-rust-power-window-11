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

use windows::core::{PCWSTR, PROPVARIANT};
use windows::Win32::Media::MediaFoundation::{
    IMFAttributes, IMFMediaType, IMFSample, IMFSourceReader, MFCreateAttributes,
    MFCreateMediaType, MFCreateSourceReaderFromURL, MFMediaType_Video,
    MFStartup, MF_MT_DEFAULT_STRIDE, MF_MT_FRAME_RATE,     MF_MT_FRAME_SIZE, MF_MT_MAJOR_TYPE, MF_MT_SUBTYPE, MF_MT_YUV_MATRIX,
    MF_PD_DURATION, MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS,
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
}

impl Default for PlaybackOptions {
    fn default() -> Self {
        Self {
            looping: true,
            muted: true,
            volume: 1.0,
            rate: 1.0,
        }
    }
}

struct State {
    queue: VecDeque<DecodedVideoFrame>,
    paused: bool,
    stop: bool,
    looping: bool,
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
        let slack = 0.5
            / state
                .info
                .map(|info| info.frame_rate)
                .unwrap_or(30.0)
                .max(1.0);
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

fn wide(path: &Path) -> Vec<u16> {
    let text = path.to_string_lossy().replace('\\', "/");
    let url = if text.starts_with('/') {
        format!("file://{text}")
    } else {
        format!("file:///{text}")
    };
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

fn decode_inner(path: &Path, shared: &Arc<Shared>) -> Result<(), String> {
    let mut attrs: Option<IMFAttributes> = None;
    unsafe { MFCreateAttributes(&mut attrs, 2) }.map_err(|err| format!("attributes: {err}"))?;
    let attrs = attrs.ok_or("attributes missing")?;
    let _ = unsafe { attrs.SetUINT32(&MF_READWRITE_ENABLE_HARDWARE_TRANSFORMS, 1) };

    let url = wide(path);
    let reader = unsafe {
        MFCreateSourceReaderFromURL(PCWSTR(url.as_ptr()), &attrs)
            .map_err(|err| format!("open {}: {err}", path.display()))?
    };
    let stream = MF_SOURCE_READER_FIRST_VIDEO_STREAM.0 as u32;
    set_nv12(&reader, stream)?;
    let (width, height, frame_rate, stride_signed) = read_media_info(&reader, stream)?;
    if width == 0 || height == 0 || width > MAX_EDGE || height > MAX_EDGE {
        return Err(format!("unsupported frame size {width}x{height}"));
    }
    let stride = stride_signed.unsigned_abs().max(width);
    let duration = unsafe { reader.GetPresentationAttribute(stream, &MF_PD_DURATION) }
        .ok()
        .and_then(|value| i64::try_from(&value).ok())
        .filter(|ticks| *ticks > 0)
        .map(|ticks| ticks as f64 / TICKS_PER_SEC);

    {
        let mut state = lock(shared);
        state.info = Some(VideoInfo {
            width,
            height,
            frame_rate,
            duration,
            // Source Reader does not say whether a hardware MFT supplied the
            // frames, so report Software rather than claim DXVA.
            hardware: HwBackend::Software,
        });
        shared.wake.notify_all();
    }

    let matrix = read_matrix(&reader, stream, height);
    let mut loop_offset = 0.0f64;
    let mut last_pts = 0.0f64;
    let frame_step = 1.0 / frame_rate.max(1.0);

    loop {
        {
            let state = lock(shared);
            if state.stop {
                return Ok(());
            }
        }
        {
            let mut state = lock(shared);
            while (state.paused || state.queue.len() >= RING) && !state.stop {
                let (guard, _) = shared
                    .wake
                    .wait_timeout(state, Duration::from_millis(100))
                    .unwrap_or_else(|poisoned| poisoned.into_inner());
                state = guard;
            }
            if state.stop {
                return Ok(());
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
            if let Ok(frame) = sample_to_frame(&sample, width, height, stride, matrix) {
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
            let restart = PROPVARIANT::from(0i64);
            let _ = unsafe {
                reader.SetCurrentPosition(std::ptr::null(), &restart as *const PROPVARIANT)
            };
            if failed {
                std::thread::sleep(Duration::from_millis(50));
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
}
