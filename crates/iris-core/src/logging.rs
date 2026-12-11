//! Process-wide tracing setup.
//!
//! Call [`init`] once, from the daemon or from the Tauri process. Libraries
//! should emit `tracing` events and leave the subscriber to the binary.

use tracing_subscriber::EnvFilter;

use crate::config::LogConfig;
use crate::error::Error;

/// Daemon log directory: `%LOCALAPPDATA%\iris\logs` on Windows.
pub fn log_dir() -> std::path::PathBuf {
    #[cfg(windows)]
    {
        if let Some(root) = std::env::var_os("LOCALAPPDATA") {
            if !root.is_empty() {
                return std::path::PathBuf::from(root).join("iris").join("logs");
            }
        }
    }
    if let Some(root) = std::env::var_os("XDG_STATE_HOME") {
        if !root.is_empty() {
            return std::path::PathBuf::from(root).join("iris").join("logs");
        }
    }
    std::env::temp_dir().join("iris").join("logs")
}

/// Today's rotating daemon log file inside [`log_dir`].
pub fn log_file() -> std::path::PathBuf {
    log_dir().join(format!("iris-daemon-{}.log", date_stamp()))
}

fn date_stamp() -> String {
    let days = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() / 86_400)
        .unwrap_or(0);
    // Civil date from days since 1970-01-01 (Howard Hinnant's algorithm).
    let z = i64::try_from(days).unwrap_or(0) + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 400);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { y + 1 } else { y };
    format!("{year:04}-{month:02}-{day:02}")
}

/// Install a stderr [`tracing`] subscriber from `config`.
///
/// The filter string is an `EnvFilter` directive (`info`, `iris_daemon=debug`).
/// This function does not read `RUST_LOG`. A second call returns
/// [`Error::LogInit`] because the subscriber is process-global.
pub fn init(config: &LogConfig) -> Result<(), Error> {
    let directive = config.directive();
    let filter = EnvFilter::try_new(directive).map_err(|err| Error::LogFilter {
        filter: directive.to_owned(),
        detail: err.to_string(),
    })?;
    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_ansi(false)
        .with_writer(MirroredWriter::default)
        .try_init()
        .map_err(|err| Error::LogInit(err.to_string()))
}

/// One write going to both stderr and the daily log file.
struct MirroredWriter {
    file: Option<std::fs::File>,
}

impl Default for MirroredWriter {
    fn default() -> Self {
        let file = std::fs::create_dir_all(log_dir()).ok().and_then(|()| {
            std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(log_file())
                .ok()
        });
        Self { file }
    }
}

impl std::io::Write for MirroredWriter {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        let _ = std::io::stderr().write_all(buf);
        if let Some(file) = self.file.as_mut() {
            let _ = file.write_all(buf);
        }
        Ok(buf.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        let _ = std::io::stderr().flush();
        if let Some(file) = self.file.as_mut() {
            let _ = file.flush();
        }
        Ok(())
    }
}

/// Parse a filter directive without installing it.
pub fn parse_directive(directive: &str) -> Result<(), Error> {
    let directive = crate::config::normalize_filter(directive);
    EnvFilter::try_new(directive)
        .map(|_| ())
        .map_err(|err| Error::LogFilter {
            filter: directive.to_owned(),
            detail: err.to_string(),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn info_directive_parses() {
        assert!(parse_directive("info").is_ok());
    }

    #[test]
    fn broken_directive_is_an_error() {
        let err = parse_directive("[").expect_err("unclosed directive");
        assert!(matches!(err, Error::LogFilter { .. }));
    }
}
