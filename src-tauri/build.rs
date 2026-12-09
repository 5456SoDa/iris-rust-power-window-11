//! Bundle setup for the manager.
//!
//! The installer must ship `iris-daemon`, so `tauri.conf.json` lists it in
//! `bundle.externalBin`. Tauri fails the build when that file is absent, which
//! would break a plain `cargo build` on a fresh clone. This script puts a copy
//! in place first: the real binary when one is already built, a placeholder
//! otherwise. `bun run sidecar` always writes the real binary before a bundle.

use std::path::{Path, PathBuf};

fn main() {
    ensure_sidecar();
    tauri_build::build()
}

fn ensure_sidecar() {
    let target = std::env::var("TARGET").unwrap_or_default();
    let profile = std::env::var("PROFILE").unwrap_or_else(|_| "debug".to_owned());
    let exe = if target.contains("windows") {
        ".exe"
    } else {
        ""
    };
    let name = format!("iris-daemon-{target}{exe}");
    let destination = Path::new("binaries").join(&name);
    println!("cargo:rerun-if-changed=binaries");
    if destination.is_file() {
        return;
    }
    if let Some(dir) = target_dir(&profile) {
        let source = dir.join(format!("iris-daemon{exe}"));
        if source.is_file() {
            if let Some(parent) = destination.parent() {
                let _ = std::fs::create_dir_all(parent);
            }
            if std::fs::copy(&source, &destination).is_ok() {
                return;
            }
        }
    }
    if let Some(parent) = destination.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    println!(
        "cargo:warning=iris: wrote a placeholder for {name}. Run `bun run sidecar` before you bundle."
    );
    if std::fs::write(
        &destination,
        b"Placeholder written by build.rs. Run `bun run sidecar` to build iris-daemon.\n",
    )
    .is_err()
    {
        println!(
            "cargo:warning=iris: could not write the {} placeholder",
            name
        );
    }
}

/// Cargo target directory: `CARGO_TARGET_DIR` or the parent of `OUT_DIR`.
fn target_dir(profile: &str) -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("CARGO_TARGET_DIR") {
        return Some(PathBuf::from(dir));
    }
    let out = PathBuf::from(std::env::var_os("OUT_DIR")?);
    // <target>/<profile>/build/<package>-<hash>/out
    let root = out.ancestors().nth(4)?.to_path_buf();
    if root.join(profile).is_dir() {
        Some(root)
    } else {
        None
    }
}
