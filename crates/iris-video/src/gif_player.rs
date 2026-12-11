//! GIF playback on Windows as composed RGBA frames.
//!
//! [`image`]'s GIF decoder already composites sub-rectangle frames onto a
//! full canvas honoring disposal methods, so each decoded frame is a full
//! picture plus its delay. Frames are decoded once at open and kept owned;
//! the daemon uploads only the frame that is due and reuses its GPU texture.

use std::path::Path;
use std::time::Duration;

use image::{AnimationDecoder, ImageDecoder, RgbaImage};

use crate::error::Error;

/// One composed GIF picture and how long it stays on screen.
#[derive(Debug, Clone)]
pub struct GifFrame {
    pub width: u32,
    pub height: u32,
    /// RGBA8, tightly packed as `width * height * 4` bytes.
    pub rgba: Vec<u8>,
    /// Seconds this frame is shown before the next one.
    pub delay: f64,
}

/// A decoded GIF with a media-time frame lookup.
#[derive(Debug)]
pub struct GifPlayer {
    frames: Vec<GifFrame>,
    width: u32,
    height: u32,
}

impl GifPlayer {
    /// Decode every frame of `path`. A single-picture GIF yields one frame.
    pub fn open(path: &Path) -> Result<Self, Error> {
        let meta = std::fs::symlink_metadata(path)
            .map_err(|err| Error::open(path, err.to_string()))?;
        if !meta.file_type().is_file() {
            return Err(Error::open(path, "not a regular file"));
        }
        let file = std::fs::File::open(path).map_err(|err| Error::open(path, err.to_string()))?;
        let reader = std::io::BufReader::new(file);
        let decoder = image::codecs::gif::GifDecoder::new(reader)
            .map_err(|err| Error::open(path, err.to_string()))?;
        let (width, height) = decoder.dimensions();
        if width == 0 || height == 0 {
            return Err(Error::open(path, "GIF has a zero dimension"));
        }
        let gif = decoder;
        let mut frames = Vec::new();
        for frame in gif.into_frames() {
            let frame = frame.map_err(|err| Error::open(path, err.to_string()))?;
            let (numer, denom) = frame.delay().numer_denom_ms();
            let millis = if denom == 0 {
                100.0
            } else {
                f64::from(numer) / f64::from(denom)
            };
            let delay = (millis / 1000.0).max(0.01);
            let buffer: RgbaImage = frame.into_buffer();
            let (fw, fh) = buffer.dimensions();
            if fw != width || fh != height {
                return Err(Error::open(path, "GIF frame size changed mid-stream"));
            }
            frames.push(GifFrame {
                width,
                height,
                rgba: buffer.into_raw(),
                delay,
            });
        }
        if frames.is_empty() {
            return Err(Error::open(path, "GIF has no frames"));
        }
        Ok(Self {
            frames,
            width,
            height,
        })
    }

    pub fn size(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    pub fn frame_count(&self) -> usize {
        self.frames.len()
    }

    /// Total loop length in seconds.
    pub fn duration(&self) -> f64 {
        self.frames.iter().map(|frame| frame.delay).sum()
    }

    /// Index of the frame shown at `media_time` (seconds, looping).
    pub fn index_at(&self, media_time: f64) -> usize {
        let total = self.duration().max(f64::EPSILON);
        let mut t = media_time.rem_euclid(total);
        for (index, frame) in self.frames.iter().enumerate() {
            if t < frame.delay {
                return index;
            }
            t -= frame.delay;
        }
        self.frames.len().saturating_sub(1)
    }

    /// Frame shown at `media_time` (seconds, looping). Keeps the lookup O(n)
    /// in frame count only; callers cache the index between calls.
    pub fn frame_at(&self, media_time: f64) -> &GifFrame {
        let total = self.duration().max(f64::EPSILON);
        let mut t = media_time.rem_euclid(total);
        for frame in &self.frames {
            if t < frame.delay {
                return frame;
            }
            t -= frame.delay;
        }
        self.frames.last().expect("non-empty GIF")
    }

    /// Delay of the frame at `media_time`, for pacing uploads.
    pub fn delay_at(&self, media_time: f64) -> Duration {
        Duration::from_secs_f64(self.frame_at(media_time).delay.clamp(0.01, 60.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frame_lookup_wraps_and_floors() {
        let player = GifPlayer {
            frames: vec![
                GifFrame {
                    width: 1,
                    height: 1,
                    rgba: vec![0; 4],
                    delay: 0.1,
                },
                GifFrame {
                    width: 1,
                    height: 1,
                    rgba: vec![255; 4],
                    delay: 0.2,
                },
            ],
            width: 1,
            height: 1,
        };
        assert_eq!(player.frame_at(0.05).rgba[0], 0);
        assert_eq!(player.frame_at(0.15).rgba[0], 255);
        assert_eq!(player.frame_at(0.35).rgba[0], 0);
        assert_eq!(player.frame_at(-0.05).rgba[0], 255);
    }

    #[test]
    fn missing_file_names_the_path() {
        let path = Path::new("iris-gif-missing.gif");
        let err = GifPlayer::open(path).expect_err("missing file opens");
        assert!(err.to_string().contains("iris-gif-missing.gif"));
    }
}
