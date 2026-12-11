# Changelog

All notable changes to Lumora are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Lumora uses a two-part version: `0.1.x` is a patch line.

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
