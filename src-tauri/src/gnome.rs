//! GNOME Shell extension install and status for the manager.
//!
//! GNOME has no layer-shell, so video behind the desktop needs the Shell
//! extension in `gnome-extension/`. The extension files are embedded here and
//! written to the user's extension directory on request. GNOME Shell loads
//! extensions once per login, so a fresh install or an update takes effect
//! after the user logs out and back in. The status call asks the running Shell
//! over D-Bus so the UI can say which of those cases applies.

use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

use serde::Serialize;

/// Extension UUID, as GNOME Shell knows it.
pub const UUID: &str = "iris-wallpaper@iris";

const EXTENSION_JS: &str = include_str!("../../gnome-extension/iris-wallpaper@iris/extension.js");
const METADATA_JSON: &str = include_str!("../../gnome-extension/iris-wallpaper@iris/metadata.json");

/// What the manager knows about the extension on this machine.
#[derive(Debug, Clone, Serialize)]
pub struct ExtensionStatus {
    /// True on a GNOME session. Other desktops do not need the extension.
    pub gnome: bool,
    /// The extension directory exists in the user's extension path.
    pub installed: bool,
    /// `version` from the installed `metadata.json`.
    pub installed_version: Option<u32>,
    /// `version` from the copy embedded in this manager.
    pub bundled_version: u32,
    /// `active`, `inactive`, `error`, `out_of_date`, `initialized`,
    /// `missing`, or `unknown`.
    pub state: String,
    /// Raw Shell `ExtensionState`, when the Shell answered.
    pub state_code: Option<u32>,
    /// The installed files differ from the loaded ones, or the Shell has not
    /// loaded the extension at all. A new login fixes both.
    pub needs_relogin: bool,
    /// Why the Shell could not be asked, when `state` is `unknown`.
    pub detail: Option<String>,
    /// Where the extension is, or would be, installed.
    pub path: String,
}

/// Report the extension state. Safe to call on any platform.
#[tauri::command]
pub async fn gnome_extension_status() -> ExtensionStatus {
    tokio::task::spawn_blocking(status)
        .await
        .unwrap_or_else(|_| status())
}

/// Write the embedded extension into the user's extension directory and ask
/// GNOME Shell to enable it.
#[tauri::command]
pub async fn install_gnome_extension() -> Result<ExtensionStatus, String> {
    tokio::task::spawn_blocking(install_sync)
        .await
        .map_err(|err| format!("extension install task failed: {err}"))?
}

fn install_sync() -> Result<ExtensionStatus, String> {
    if !cfg!(target_os = "linux") {
        return Err("the GNOME extension is only used on Linux desktop sessions".to_owned());
    }
    let dir = extension_dir().ok_or_else(|| "the home directory is unknown".to_owned())?;
    fs::create_dir_all(&dir).map_err(|err| format!("{}: {err}", dir.display()))?;
    write_atomic(&dir.join("extension.js"), EXTENSION_JS)?;
    write_atomic(&dir.join("metadata.json"), METADATA_JSON)?;
    // Enabling only works once the Shell has loaded the extension, which is
    // after the next login for a fresh install. The gsettings entry is still
    // written now so that login picks it up enabled.
    let _ = run(
        Command::new("gnome-extensions").args(["enable", UUID]),
        Duration::from_secs(5),
    );
    Ok(status())
}

fn status() -> ExtensionStatus {
    let gnome = is_gnome_session();
    let dir = extension_dir();
    let installed = dir
        .as_ref()
        .is_some_and(|dir| dir.join("metadata.json").is_file());
    let installed_version = dir
        .as_ref()
        .filter(|_| installed)
        .and_then(|dir| fs::read_to_string(dir.join("metadata.json")).ok())
        .and_then(|text| metadata_version(&text));
    let bundled_version = metadata_version(METADATA_JSON).unwrap_or(0);
    let (state, state_code, detail) = if gnome {
        shell_state()
    } else {
        ("missing".to_owned(), None, None)
    };
    let loaded = matches!(
        state.as_str(),
        "active" | "inactive" | "error" | "initialized" | "out_of_date"
    );
    let needs_relogin = installed && (!loaded || installed_version != Some(bundled_version));
    ExtensionStatus {
        gnome,
        installed,
        installed_version,
        bundled_version,
        state,
        state_code,
        needs_relogin,
        detail,
        path: dir.map(|dir| dir.display().to_string()).unwrap_or_default(),
    }
}

fn is_gnome_session() -> bool {
    if !cfg!(target_os = "linux") {
        return false;
    }
    std::env::var("XDG_CURRENT_DESKTOP")
        .map(|value| value.to_ascii_uppercase().contains("GNOME"))
        .unwrap_or(false)
}

fn extension_dir() -> Option<PathBuf> {
    // GNOME Shell runs on Linux only. Other platforms never install or
    // report a copy, and the manager hides the section there.
    if !cfg!(target_os = "linux") {
        return None;
    }
    let base = match std::env::var_os("XDG_DATA_HOME").filter(|value| !value.is_empty()) {
        Some(value) => PathBuf::from(value),
        None => PathBuf::from(std::env::var_os("HOME")?)
            .join(".local")
            .join("share"),
    };
    Some(base.join("gnome-shell").join("extensions").join(UUID))
}

fn metadata_version(text: &str) -> Option<u32> {
    let value: serde_json::Value = serde_json::from_str(text).ok()?;
    value
        .get("version")?
        .as_u64()
        .and_then(|v| u32::try_from(v).ok())
}

fn shell_state() -> (String, Option<u32>, Option<String>) {
    let output = match run(
        Command::new("gdbus").args([
            "call",
            "--session",
            "--dest",
            "org.gnome.Shell",
            "--object-path",
            "/org/gnome/Shell",
            "--method",
            "org.gnome.Shell.Extensions.GetExtensionInfo",
            UUID,
        ]),
        Duration::from_secs(3),
    ) {
        Ok(output) => output,
        Err(err) => return ("unknown".to_owned(), None, Some(err)),
    };
    if !output.status.success() {
        return (
            "unknown".to_owned(),
            None,
            Some(String::from_utf8_lossy(&output.stderr).trim().to_owned()),
        );
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let (state, code) = parse_state(&text);
    (state.to_owned(), code, None)
}

/// Map the `GetExtensionInfo` reply onto a state name.
pub(crate) fn parse_state(text: &str) -> (&'static str, Option<u32>) {
    let text = text.trim();
    if text.is_empty() || text.contains("@a{sv} {}") {
        return ("missing", None);
    }
    let Some(start) = text.find("'state': <") else {
        return ("missing", None);
    };
    let rest = &text[start + "'state': <".len()..];
    let digits: String = rest
        .chars()
        .take_while(|ch| ch.is_ascii_digit() || *ch == '.')
        .collect();
    let code = digits
        .split('.')
        .next()
        .and_then(|whole| whole.parse::<u32>().ok());
    let name = match code {
        Some(1) => "active",
        Some(2) => "inactive",
        Some(3) => "error",
        Some(4) => "out_of_date",
        Some(6) => "initialized",
        Some(99) | None => "missing",
        Some(_) => "inactive",
    };
    (name, code)
}

fn write_atomic(path: &std::path::Path, text: &str) -> Result<(), String> {
    let temporary = path.with_extension("tmp");
    fs::write(&temporary, text).map_err(|err| format!("{}: {err}", temporary.display()))?;
    fs::rename(&temporary, path).map_err(|err| format!("{}: {err}", path.display()))
}

fn run(command: &mut Command, limit: Duration) -> Result<std::process::Output, String> {
    use std::process::Stdio;

    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|err| err.to_string())?;
    let started = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < limit => {
                std::thread::sleep(Duration::from_millis(20));
            }
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("GNOME Shell did not answer in time".to_owned());
            }
            Err(err) => return Err(err.to_string()),
        }
    }
    child.wait_with_output().map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundled_metadata_has_a_version_and_uuid() {
        assert_eq!(metadata_version(METADATA_JSON), Some(5));
        assert!(METADATA_JSON.contains(UUID));
        assert!(EXTENSION_JS.contains("Clutter.Clone"));
        assert!(EXTENSION_JS.contains("IrisWallpaper"));
        assert!(EXTENSION_JS.contains("_isOverviewWindow"));
        assert!(EXTENSION_JS.contains("set_clip"));
    }

    #[test]
    fn extension_info_states_are_named() {
        assert_eq!(parse_state("({'state': <1.0>},)"), ("active", Some(1)));
        assert_eq!(parse_state("({'state': <2.0>},)"), ("inactive", Some(2)));
        assert_eq!(parse_state("({'state': <4.0>},)"), ("out_of_date", Some(4)));
        assert_eq!(parse_state("(@a{sv} {},)"), ("missing", None));
    }
}
