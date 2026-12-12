# Lumora

<p align="center">
  <img src="src-tauri/icons/icon.png" alt="Lumora application icon" width="120" />
</p>

<p align="center">
  <strong>Cross-platform live wallpaper engine and compositor studio for Linux and Windows.</strong><br />
  Render Wallpaper Engine packages, interactive scenes, web wallpapers, video, GIFs, and stills behind your desktop with hardware acceleration and low idle overhead.
</p>

<p align="center">
  Version <code>0.1.3</code> · IPC Protocol <code>v1</code> · Licensed under <a href="LICENSE">Apache 2.0</a>
</p>

---

## Download

Get the latest build from the [Releases page](https://github.com/5456SoDa/iris-rust-power-window-11/releases/latest).

| Platform | File | Notes |
| --- | --- | --- |
| Windows 10 / 11 (x64) | `Lumora_0.1.3_x64-setup.exe` | Installer. Adds a Start menu entry and an uninstaller. |
| Linux (x64) | `Lumora_0.1.3_amd64.deb` | Debian package. Raw `lumora` and `iris-daemon` binaries are also attached. |

Windows: this build is not code-signed yet, so SmartScreen may warn on first run. Choose **More info -> Run anyway**. Linux builds are experimental; GNOME Wayland needs the bundled Shell extension. See [Guide.md](Guide.md) and [docs/platforms.md](docs/platforms.md).

### Install and run (Windows)

1. Run the `.exe` installer and finish the wizard.
2. Start **Lumora** from the Start menu. The manager window opens and `iris-daemon` starts with it.
3. Open **Library**, choose a video, GIF, image, package, or scene, then press the play action.
4. Closing the window keeps the wallpaper running in the tray. Use the tray menu to quit.

### Install and run (Linux)

```bash
sudo apt install ./Lumora_0.1.3_amd64.deb
lumora
```

On GNOME Wayland, open **Settings -> GNOME Shell Wayland integration** inside Lumora and install the bundled extension first. On KDE Plasma, Hyprland and Sway nothing extra is needed. On X11 animated wallpapers are not available (there is no background layer); use a still image or a Wayland session. See [docs/platforms.md](docs/platforms.md).

---

## System Requirements

| Item | Minimum |
| --- | --- |
| OS | Windows 10 (1809+) or Windows 11; Linux Wayland: KDE Plasma, Hyprland, Sway and other wlroots compositors work directly, GNOME 45+ needs the bundled Shell extension. X11 is not supported (no background layer exists there) |
| CPU | 64-bit dual core |
| Memory | 4 GB (8 GB for 4K video or web wallpapers) |
| GPU | DirectX 12 or Vulkan capable, with up-to-date drivers |
| Disk | 200 MB for the app, plus space for your wallpapers |
| Extra (Windows) | Microsoft Edge WebView2 Runtime (already present on Windows 11 and most Windows 10 systems) |
| Extra (Linux) | GTK3, WebKitGTK 4.1, FFmpeg libraries, PipeWire or ALSA for audio reactivity |

---

## Screenshots

**Library** - browse folders, packages, scenes, videos, images, and stills.

![Library view](docs/images/studio.png)

**Displays & Telemetry** - output topology, live CPU and memory, and per-display playback control.

![Displays and telemetry view](docs/images/displays.png)

| **Playlist & Rotation** | **Import from URL** |
| --- | --- |
| ![Playlist view](docs/images/playlist.png) | ![Import from URL view](docs/images/import-url.png) |
| Rotate wallpapers on a schedule or shuffle a queue. | Fetch direct HTTPS images and videos into your library. |

**Settings** - scaling, playback rate, volume, looping, mute, and audio reactivity.

![Settings view](docs/images/settings.png)

---

## Overview

Lumora separates rendering from configuration using a clean, two-process desktop architecture:

1. **`iris-daemon`** owns GPU rendering (`wgpu`), compositor integration, video decoding, audio-reactive FFT capture, webview hosting, power/focus policies, and wallpaper persistence across restarts.
2. **The Lumora app (Tauri Desktop Studio)** provides a responsive, dual-theme management interface over local IPC. Closing the manager window keeps wallpapers running cleanly in the background; clearing an assignment stops playback immediately.

Lumora is strictly a local desktop application built for the user who launches it. Read [docs/security-model.md](docs/security-model.md) for IPC, file-access, and URL import boundaries.

---

## Key Capabilities

* **Multi-Format Wallpaper Support**
  * **Packages & Scenes**: Opens Wallpaper Engine `.pkg` archives you already own on disk (`.tex` textures, `scene.json` layered compositions, emitters, shaders) and directory-based scenes. Lumora never ships or downloads `.pkg` files; no sample package is in this repository.
  * **Video & Animated GIF**: Hardware-accelerated decoding on Linux (VA-API, NVDEC, software fallback via FFmpeg). Windows decodes video with Media Foundation and GIF with the `image` decoder, then draws both through wgpu behind the desktop icons.
  * **Interactive HTML / Web**: Sandboxed WebKitGTK (Linux) and WebView2 (Windows) hosting with custom `iris://` asset routing, pointer forwarding, and live telemetry/audio bridges.
  * **Still Images**: Native composited rendering or desktop-background integration with `Fill`, `Fit`, `Stretch`, and `Center` scaling modes.
* **Studio Control Interface**
  * **Library & Inspector**: Browse local directories with batched thumbnails, async package previews, instant search (`/`), media-type filtering, grid/list layouts, favorites, copyable paths, drag-and-drop loading, and inline scaling, speed, volume, and audio-reactive tuning.
  * **Multi-Monitor Topology & Telemetry**: Visual display layout matching real output aspect ratios, per-monitor target selection and pause/clear controls, plus live CPU sparklines, memory bars, network utilization, and AC/battery status.
  * **Slideshows & Playlists**: Build multi-image slideshows with Shift-click range selection or maintain persistent rotating queues with shuffle and a live transition countdown.
  * **Direct HTTPS Media Importer**: Fetch remote images and videos (`mp4`, `webm`, `mov`, `mkv`, `png`, `jpg`, `gif`, `bmp`, up to `512 MB`) directly into `Pictures/Lumora/Imports` with private-IP, loopback, credential, and redirect SSRF protections.
  * **GNOME Wayland Integration**: Built-in status diagnostics and one-click installation for the bundled `iris-wallpaper@iris` GNOME Shell extension.
* **System & Power Awareness**
  * Configurable active FPS caps and battery-saver frame limits.
  * Automatic playback suspension when fullscreen applications or games are detected.

---

## Platform Support

| Platform | Desktop Presentation | Video & GIF | Interactive Web | Audio Reactivity |
| --- | --- | --- | --- | --- |
| **Linux (wlroots Wayland)** | Native `zwlr_layer_shell_v1`, paced by `wl_surface.frame` | FFmpeg (VA-API, NVDEC, software) | WebKitGTK | PipeWire / ALSA FFT via `cpal` |
| **Linux (GNOME Wayland)** | GSettings (`picture-uri`) for stills; `iris-wallpaper@iris` extension for animated media | FFmpeg piped cleanly to Shell source | WebKitGTK via extension host | PipeWire / ALSA FFT via `cpal` |
| **Windows 10 / 11 (`x86_64`)** | Borderless host window attached to desktop `Progman` / `WorkerW` (`Per-Monitor V2` DPI + `TaskbarCreated` recovery) | Media Foundation (NV12) and `image` GIF into wgpu surfaces | WebView2 | WASAPI loopback FFT |

---

## Architecture & Repository Layout

```text
crates/
  iris-core/              JSON-RPC 2.0 framing, config types, transport, logging
  iris-pkg/               .pkg archive reader, .tex texture decoder, scene/project JSON
  iris-render/            wgpu 23 rendering surface, pipelines, and WGSL shaders
  iris-backend-wayland/   Wayland wlroots layer-shell output lifecycle
  iris-backend-windows/   Windows WorkerW injection, monitor enumeration, WASAPI loopback
  iris-video/             FFmpeg video on Linux; Media Foundation video and GIF on Windows
  iris-scene/             2D/particle/shader scene runtime and FFT analyzer
  iris-telemetry/         CPU, per-core load, memory, network, battery, and fullscreen/game probes
  iris-web/               wry webview lifecycle, custom protocol assets, JS telemetry bridge
  iris-daemon/            IPC daemon, frame scheduler, per-monitor state, desktop integration

src-tauri/                Tauri v2 host, tray controls, daemon supervisor, URL importer, GNOME helper
src/                      React 19 + TypeScript + Tailwind CSS v4 desktop studio frontend
gnome-extension/          Bundled GNOME Shell extension (iris-wallpaper@iris)
docs/                     Architecture, building, IPC, platform notes, operations, security
.github/workflows/        Automated Linux & Windows release binary workflows
```

---

## Getting Started

### Prerequisites

Install Rust (`1.80+`), Bun (`1.x+`), and the platform native dependencies (GTK3, WebKitGTK 4.1, Wayland, ALSA, and FFmpeg development headers on Linux) documented in [docs/building.md](docs/building.md).

### Install & Run in Development

1. Install frontend dependencies:

   ```bash
   bun install
   ```

2. Run the desktop studio (automatically builds the frontend and supervises `iris-daemon` if built/available):

   ```bash
   bun run tauri dev
   ```

3. Optionally run the engine daemon manually in another terminal:

   ```bash
   cargo run -p iris-daemon --bin iris-daemon
   ```

> **GNOME Wayland Users:** Because GNOME Shell does not expose `zwlr_layer_shell_v1`, animated video/GIF wallpapers rely on the bundled `iris-wallpaper@iris` extension. Open **Settings -> GNOME Shell Wayland integration** inside Lumora to install or update it with one click, then log out and back in if prompted. See [Guide.md](Guide.md) and [docs/platforms.md](docs/platforms.md) for details.

---

## IPC & Local Transport

Messages between the Tauri manager (or external tooling) and `iris-daemon` use length-prefixed JSON-RPC 2.0 (`u32` little-endian header, capped at `16 MiB` per frame):

* **Linux Socket**: `$XDG_RUNTIME_DIR/iris/iris.sock` (`0700` parent directory, `0600` socket) or `/tmp/iris-$UID.sock` fallback.
* **Windows Named Pipe**: `\\.\pipe\iris-ipc-{user}` using `first_pipe_instance`.
* **Core Methods**: `ping`, `list_monitors`, `get_status`, `apply_wallpaper`, `pause`, `resume`, `clear`, `set_pointer`, `get_telemetry`, `shutdown`.

See [docs/ipc.md](docs/ipc.md) for full request/response schemas.

---

## Verification & Releases

### Local Checks

Run frontend and Rust verification commands individually:

```bash
bun run build
cargo fmt --all -- --check
cargo test --offline --lib
cargo test --offline -p iris --lib
cargo check --workspace --offline
cargo check --workspace --target x86_64-pc-windows-gnu --offline
```

`cargo test` exercises the core engine crates without opening a GUI window or requiring a live Wayland/Windows compositor; `cargo test -p iris --lib` covers the Tauri command and client tests.

### Automated Releases

Pushing a version tag (`v*`) triggers [`.github/workflows/binaries.yml`](.github/workflows/binaries.yml), which builds release artifacts for Linux (`x86_64`) and Windows (`x86_64`) including `iris-daemon` sidecars and attaches them to the GitHub Release.

---

## Documentation

| Document | Purpose |
| --- | --- |
| [Guide.md](Guide.md) | User walkthrough, display setup, and GNOME Wayland guide |
| [docs/architecture.md](docs/architecture.md) | Process boundaries across daemon, renderer, webview, and Tauri UI |
| [docs/building.md](docs/building.md) | Toolchains, system libraries, and cross-compilation instructions |
| [docs/operations.md](docs/operations.md) | Daemon startup, recovery, persistence, and troubleshooting |
| [docs/platforms.md](docs/platforms.md) | Linux Wayland/GNOME vs. Windows WorkerW behavior |
| [docs/formats.md](docs/formats.md) | Asset detection rules for packages, scenes, videos, GIFs, and images |
| [docs/ipc.md](docs/ipc.md) | Length-prefixed JSON-RPC 2.0 specification |
| [docs/security-model.md](docs/security-model.md) | Threat model, IPC permissions, URL validation, and sandboxing |
| [docs/testing.md](docs/testing.md) | Test strategy and headless verification notes |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Patch workflow and coding standards |
| [SECURITY.md](SECURITY.md) | Private vulnerability disclosure process |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) | Community standards |

---

## License

Lumora is distributed under the [Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for attribution notices. Third-party crate and npm package licenses are recorded in `Cargo.lock` and `bun.lock`.
