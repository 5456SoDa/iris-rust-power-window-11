# Changelog

All notable changes to Lumora are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Lumora uses a two-part version: `0.1.x` is a patch line.

## [Unreleased]

## [0.1.4] - 2026-12-12

### Added

- Wallpaper playback now pauses automatically on screen lock and on
  suspend on Windows, regardless of the fullscreen-pause settings, and
  resumes after wake with the media clock rebased (no jump by the slept
  duration). Web wallpapers get the same hard pause.
- Fullscreen detection also covers occlusion on Windows: several visible
  windows that together hide the desktop pause playback like a fullscreen
  window does.
- The previous Windows desktop picture is saved before the first apply
  and restored when the wallpaper is cleared, when the daemon shuts down,
  and when Lumora is uninstalled (but not on upgrade).

### Security

- Web wallpapers served from `iris://wallpaper` now carry a strict
  Content Security Policy: default `none`, scripts/styles/media only from
  the wallpaper's own files, and no network connections. A page that tries
  to fetch `https:` URLs or load `file:` assets is blocked by the webview.

### Fixed

- Video wallpapers (MP4 and other Media Foundation formats) failed to start on
  Windows with `open \\?\C:\...: The system cannot find the path specified.
  (0x80070003)`. The daemon passes a canonical path, which starts with the
  extended-length prefix `\\?\`, and the decoder built its `file://` URL from
  that prefix. Media Foundation cannot read it. The prefix is now removed, and
  spaces and non-ASCII bytes are percent-encoded.
- The clip length showed as unknown: the duration was read from the video
  stream instead of the media source.
- Video decode on Windows now uses the GPU hardware decoder when the
  machine has one (DXVA via a D3D11 device manager). Previously the
  reader silently fell back to software decoding and used several CPU
  cores for 4K clips. The fps cap now also paces the decoder thread,
  and the presenter skips redraws when no new frame is due.
- On machines whose default GPU is AMD, hardware decode readback faults
  in the AMD driver when the app also renders on the same GPU, so those
  machines use software decode instead of crashing.

## [0.1.3] - 2026-12-11

### Fixed

- The target name in Thai stayed English: buttons, toasts, and the inspector
  said "All displays" and "Display 1" inside the Thai interface. They now use
  Thai labels ("ทุกจอ", "จอหลัก", "จอ 1").
- Settings showed the GNOME Shell extension section on Windows, and the install
  button wrote a GNOME extension into `%USERPROFILE%\.local\share` there. The
  section is now Linux + GNOME only, and the install command refuses other
  platforms.
- The URL importer checked the first link and the final link, but the HTTP
  client followed redirects itself, so a redirect to a local address was still
  requested. It now follows each hop itself and rejects a host that resolves to
  a loopback, private, or link-local address before the request.
- Imports went to `Wallpaper/Imports` on some machines and
  `Pictures/Iris` on others, while the UI named one folder. They now always go
  to `Pictures/Lumora/Imports`, and the UI names that folder.
- The default library lookup looked for `Pictures/Iris` only. It now prefers
  `Pictures/Lumora` and keeps `Pictures/Iris` as a fallback.
- The download request identified itself as `Iris/0.1`. It now uses the real
  product name and version.

### Changed

- The `Settings` footer shows `v0.1.3` in both languages.

### Upgrade from 0.1.2

Install `Lumora_0.1.3_x64-setup.exe` over the existing copy. The wizard keeps
the current wallpaper, settings, favorites, playlist, and sign-in entry. You do
not need to uninstall 0.1.2 first.

## [0.1.2] - 2026-12-11

### Added

- The app version is shown at the bottom of Settings, in both English and Thai.
- This changelog file. The release workflow now publishes it as the release notes.
- The test job builds the frontend, so a TypeScript error fails CI before a tag ships.

### Fixed

- `README.md` named the download files `iris_0.1.1_*`. The real files are
  `Lumora_0.1.2_x64-setup.exe` and `Lumora_0.1.2_amd64.deb`.
- Documentation said Windows video and GIF play in WebView2. They decode with
  Media Foundation and the `image` GIF decoder, then draw through wgpu.
  Corrected in `README.md`, `llms.txt`, `docs/architecture.md`,
  `docs/building.md`, `docs/formats.md`, `docs/platforms.md`, and
  `docs/operations.md`.
- Repository links in `llms.txt`, the issue templates, `SECURITY.md`,
  `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, and the GNOME extension metadata
  pointed to the old repository.
- The release workflow compared the tag with `Cargo.toml` only. It now also
  checks `package.json` and `src-tauri/tauri.conf.json`.

### Upgrade from 0.1.1

Install `Lumora_0.1.2_x64-setup.exe` over the existing copy. The wizard keeps
the current wallpaper, settings, favorites, playlist, and sign-in entry. You do
not need to uninstall 0.1.1 first.

## [0.1.1] - 2026-12-10

### Added

- Full Thai user interface. Every page and toast switches between English and
  Thai from Settings.
- Aurora icon set from `Neon Aurora Wave Icon.png`.
- `LICENSE` and `NOTICE` ship with the installer.
- The installer backs up `active-wallpaper.json` before the old uninstaller
  runs, then restores it when the install finishes.

### Changed

- Product name changed from Iris to Lumora. The installer identifier and the
  state folder stay the same, so an upgrade replaces the old copy in place.
- Autostart entry renamed from `IrisDaemon` to `LumoraDaemon` and points at
  `%LOCALAPPDATA%\Lumora\iris-daemon.exe`. The old value is removed.
- Windows video and GIF moved from WebView2 to Media Foundation with wgpu. Each
  monitor owns its own decoder.
- The playlist timer moved into the daemon, so rotation continues while the
  manager window is closed.

### Fixed

- A `$1` prefix appeared in front of the "All displays" label.
- The reinstall page now also finds a previous `iris` install and offers to run
  its uninstaller.

## [0.1.0] - 2026-12-09

- First tagged build.
