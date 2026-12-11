//! Video decode for wallpaper playback.
//!
//! Linux uses FFmpeg (VA-API / CUDA hardware decode, then software). Windows
//! uses Media Foundation's Source Reader, which prefers an NV12 output type
//! so a hardware transform can supply frames. Frames leave this crate as YUV
//! planes. The renderer owns the color conversion.
//!
//! GIFs do not go through a video decoder: [`GifPlayer`] on Windows splits a
//! GIF into composed RGBA frames and the daemon uploads the frame that is due.

mod error;
mod frame;

#[cfg(target_os = "linux")]
mod session;

#[cfg(windows)]
mod gif_player;
#[cfg(windows)]
mod mf_session;

pub use error::Error;
pub use frame::{DecodedVideoFrame, Matrix, Picture, Plane};

#[cfg(target_os = "linux")]
pub use session::{HwBackend, PlaybackOptions, VideoInfo, VideoPlayer};

#[cfg(windows)]
pub use gif_player::{GifFrame, GifPlayer};
#[cfg(windows)]
pub use mf_session::{HwBackend, PlaybackOptions, VideoInfo, VideoPlayer};

/// `true` where a video decoder is linked (Linux FFmpeg, Windows Media Foundation).
pub fn supported() -> bool {
    cfg!(any(target_os = "linux", windows))
}
