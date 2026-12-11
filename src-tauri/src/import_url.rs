//! Download a direct image or video URL into the local library.
//!
//! Only `http` and `https` are accepted. The response must be a known media
//! type, and the body is capped at 512 MiB. HTML pages are rejected so a
//! website link has to be the file itself, not a gallery page.
//!
//! The host must resolve to a public address. Redirects are followed by this
//! module, not by the HTTP client, so every hop is checked before it is
//! requested. That blocks a public link that redirects to the local network.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Serialize;

const MAX_BYTES: u64 = 512 * 1024 * 1024;
const MAX_REDIRECTS: usize = 5;

/// A file saved from a remote URL.
#[derive(Debug, Clone, Serialize)]
pub struct ImportedMedia {
    /// Absolute path of the saved file.
    pub path: String,
    /// `image` or `video`.
    pub kind: String,
    /// Bytes written.
    pub bytes: u64,
}

/// Fetch `url` and store it under `Pictures/Lumora/Imports`.
#[tauri::command]
pub async fn import_media_url(url: String) -> Result<ImportedMedia, String> {
    let start = validate_url(&url)?;
    let response = fetch(start).await?;
    if !response.status().is_success() {
        return Err(format!("download: HTTP {}", response.status()));
    }
    let final_url = response.url().clone();
    if let Some(length) = response.content_length() {
        if length > MAX_BYTES {
            return Err("download: file is larger than 512 MiB".to_owned());
        }
    }
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .map(str::to_owned);
    let extension = media_extension(final_url.path(), content_type.as_deref())?;
    let kind = if is_video(extension) {
        "video"
    } else {
        "image"
    };
    let directory = import_dir()?;
    let stem = stem_from(final_url.path());
    let (tx, mut rx) = tokio::sync::mpsc::channel::<Vec<u8>>(4);
    let writer_dir = directory.clone();
    let writer = tokio::task::spawn_blocking(move || -> Result<(PathBuf, u64), String> {
        fs::create_dir_all(&writer_dir)
            .map_err(|err| format!("{}: {err}", writer_dir.display()))?;
        let destination = unique_path(&writer_dir, &stem, extension);
        let mut file = File::create(&destination)
            .map_err(|err| format!("{}: {err}", destination.display()))?;
        let mut written = 0u64;
        while let Some(chunk) = rx.blocking_recv() {
            written = written.saturating_add(chunk.len() as u64);
            if written > MAX_BYTES {
                drop(file);
                let _ = fs::remove_file(&destination);
                return Err("download: file is larger than 512 MiB".to_owned());
            }
            if let Err(err) = file.write_all(&chunk) {
                drop(file);
                let _ = fs::remove_file(&destination);
                return Err(format!("{}: {err}", destination.display()));
            }
        }
        if written == 0 {
            drop(file);
            let _ = fs::remove_file(&destination);
            return Err("download: the server returned an empty file".to_owned());
        }
        Ok((destination, written))
    });

    let mut total = 0u64;
    let mut response = response;
    let mut stream_err: Option<String> = None;
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) => {
                total = total.saturating_add(chunk.len() as u64);
                if total > MAX_BYTES {
                    stream_err = Some("download: file is larger than 512 MiB".to_owned());
                    break;
                }
                if tx.send(chunk.to_vec()).await.is_err() {
                    break;
                }
            }
            Ok(None) => break,
            Err(err) => {
                stream_err = Some(format!("download: {err}"));
                break;
            }
        }
    }
    drop(tx);
    let result = writer
        .await
        .map_err(|err| format!("download write failed: {err}"))?;
    if let Some(err) = stream_err {
        if let Ok((destination, _)) = result {
            let _ = fs::remove_file(destination);
        }
        return Err(err);
    }
    let (destination, total) = result?;
    Ok(ImportedMedia {
        path: destination.display().to_string(),
        kind: kind.to_owned(),
        bytes: total,
    })
}

/// Follow up to five redirects, checking the link and the address that the
/// host resolves to before each request.
async fn fetch(start: reqwest::Url) -> Result<reqwest::Response, String> {
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(180))
        .user_agent(concat!("Lumora/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|err| format!("download: {err}"))?;
    let mut url = start;
    for hop in 0..=MAX_REDIRECTS {
        ensure_public_host(&url).await?;
        let response = client
            .get(url.clone())
            .send()
            .await
            .map_err(|err| format!("download: {err}"))?;
        if !response.status().is_redirection() {
            return Ok(response);
        }
        if hop == MAX_REDIRECTS {
            break;
        }
        let location = response
            .headers()
            .get(reqwest::header::LOCATION)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| "download: the redirect has no location".to_owned())?;
        let next = url
            .join(location)
            .map_err(|err| format!("download: redirect: {err}"))?;
        url = validate_url(next.as_str())?;
    }
    Err("download: too many redirects".to_owned())
}

/// True for addresses that no download may reach: loopback, private,
/// link-local, multicast, unspecified, and the IPv6 unique-local range.
fn is_disallowed_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_multicast()
        }
        std::net::IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (v6.segments()[0] & 0xffc0) == 0xfe80
                || (v6.segments()[0] & 0xfe00) == 0xfc00
        }
    }
}

/// Reject the request when the host name resolves to a private address.
/// A name such as `localhost.example.com` or a rebinding name fails here.
async fn ensure_public_host(url: &reqwest::Url) -> Result<(), String> {
    let host = url
        .host_str()
        .ok_or_else(|| "url: the link has no host".to_owned())?;
    if host.parse::<std::net::IpAddr>().is_ok() {
        // validate_url already rejected a private literal.
        return Ok(());
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let addresses = tokio::net::lookup_host((host, port))
        .await
        .map_err(|err| format!("url: cannot resolve {host}: {err}"))?;
    let mut seen = false;
    for address in addresses {
        seen = true;
        if is_disallowed_ip(address.ip()) {
            return Err("url: the host resolves to a local or private address".to_owned());
        }
    }
    if seen {
        Ok(())
    } else {
        Err(format!("url: {host} did not resolve"))
    }
}

fn validate_url(raw: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(raw.trim()).map_err(|err| format!("url: {err}"))?;
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err("url: only http and https links can be downloaded".to_owned());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("url: links with a username or password are rejected".to_owned());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "url: the link has no host".to_owned())?;
    let lowered = host.to_ascii_lowercase();
    let bare = lowered
        .strip_prefix('[')
        .and_then(|s| s.strip_suffix(']'))
        .unwrap_or(&lowered);
    if bare == "localhost" || bare.ends_with(".localhost") || bare.ends_with(".local") {
        return Err("url: local addresses are rejected".to_owned());
    }
    if let Ok(ip) = bare.parse::<std::net::IpAddr>() {
        if is_disallowed_ip(ip) {
            return Err("url: local or private addresses are rejected".to_owned());
        }
    }
    Ok(url)
}

fn media_extension(path: &str, content_type: Option<&str>) -> Result<&'static str, String> {
    if let Some(extension) = path_extension(path) {
        return Ok(extension);
    }
    let mime = content_type
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let extension = match mime.as_str() {
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        "video/quicktime" => "mov",
        "video/x-matroska" => "mkv",
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/bmp" => "bmp",
        _ => {
            return Err(
                "url: the link is not a direct mp4, webm, mov, mkv, png, jpeg, gif, or bmp file"
                    .to_owned(),
            );
        }
    };
    Ok(extension)
}

fn path_extension(path: &str) -> Option<&'static str> {
    let name = path.rsplit('/').next().unwrap_or(path);
    let extension = name.rsplit_once('.')?.1.to_ascii_lowercase();
    Some(match extension.as_str() {
        "mp4" => "mp4",
        "webm" => "webm",
        "mkv" => "mkv",
        "mov" => "mov",
        "m4v" => "m4v",
        "png" => "png",
        "jpg" | "jpeg" => "jpg",
        "gif" => "gif",
        "bmp" => "bmp",
        _ => return None,
    })
}

fn is_video(extension: &str) -> bool {
    matches!(extension, "mp4" | "webm" | "mkv" | "mov" | "m4v")
}

fn stem_from(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or("wallpaper");
    let stem = name.rsplit_once('.').map(|(stem, _)| stem).unwrap_or(name);
    let mut cleaned = String::new();
    for ch in stem.chars() {
        if cleaned.len() >= 80 {
            break;
        }
        if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
            cleaned.push(ch);
        } else if ch == ' ' && !cleaned.ends_with('-') {
            cleaned.push('-');
        }
    }
    let cleaned = cleaned.trim_matches('-').to_owned();
    if cleaned.is_empty() {
        "wallpaper".to_owned()
    } else {
        cleaned
    }
}

fn unique_path(directory: &Path, stem: &str, extension: &str) -> PathBuf {
    let first = directory.join(format!("{stem}.{extension}"));
    if !first.exists() {
        return first;
    }
    for index in 2..10_000 {
        let candidate = directory.join(format!("{stem}-{index}.{extension}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    directory.join(format!("{stem}-{}.{extension}", std::process::id()))
}

fn import_dir() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .ok_or_else(|| "download: HOME is not set".to_owned())?;
    // One fixed folder on every platform, so the path in the UI is the path
    // the file lands in.
    Ok(home.join("Pictures").join("Lumora").join("Imports"))
}
