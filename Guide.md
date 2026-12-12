# Guide: build, install, and run Iris on a Linux desktop

This is the end-to-end path from a source checkout to a running live
wallpaper, as a user-level install under `$HOME`. No root is needed. It was
written against Fedora with GNOME 50 on Wayland; the steps are the same on any
distribution with the libraries listed in [docs/building.md](docs/building.md).

Iris is two programs:

| Binary | Role |
| --- | --- |
| `iris-daemon` | The engine. Owns the GPU, the video decoder, and the wallpaper windows. |
| `iris` | The manager. Tray icon and the window where you pick wallpapers. Starts the engine when it is not running. |

On GNOME a third piece is needed for video and GIF: the Shell extension in
`gnome-extension/iris-wallpaper@iris`. Still images do not need it.

Desktops without Wayland layer-shell (GNOME, and every X11 session) cannot
show an animated wallpaper on a GPU layer. Use a still image there, or log
in to KDE Plasma, Hyprland or Sway. Details: [docs/platforms.md](docs/platforms.md).

## 1. Build the release binaries

From the repository root:

```bash
bun install
cargo build --release -p iris-daemon
bun run tauri build --no-bundle
```

The second command takes a few minutes: the release profile uses LTO. When it
finishes you have:

```text
target/release/iris-daemon
target/release/iris
```

`--no-bundle` skips the `.rpm`/`.deb`/AppImage step, which is not needed for a
user-level install. Drop the flag if you want distribution packages and have
the bundling tools installed.

## 2. Install the binaries

```bash
install -m 755 target/release/iris-daemon ~/.local/bin/iris-daemon
install -m 755 target/release/iris ~/.local/bin/iris
```

`~/.local/bin` must be on your `PATH`. Check with `echo "$PATH"`; most
distributions add it in `~/.profile` or `~/.bash_profile` when the directory
exists. The manager looks for `iris-daemon` on `PATH` first and next to its
own executable second, so keeping both in `~/.local/bin` works.

## 3. Desktop entry and icon

So the manager appears in the app grid:

```bash
mkdir -p ~/.local/share/applications ~/.local/share/icons/hicolor/scalable/apps \
  ~/.local/share/icons/hicolor/128x128/apps ~/.local/share/icons/hicolor/256x256/apps
cp public/logo.svg ~/.local/share/icons/hicolor/scalable/apps/iris.svg
cp src-tauri/icons/128x128.png ~/.local/share/icons/hicolor/128x128/apps/iris.png
cp src-tauri/icons/128x128@2x.png ~/.local/share/icons/hicolor/256x256/apps/iris.png

cat > ~/.local/share/applications/iris.desktop <<'DESKTOP'
[Desktop Entry]
Name=Iris
Comment=Live wallpaper manager
Exec=/home/YOU/.local/bin/iris
Icon=iris
Terminal=false
Type=Application
Categories=Utility;Graphics;
StartupNotify=true
DESKTOP
update-desktop-database ~/.local/share/applications
```

Replace `/home/YOU` with your home directory. `Exec` does not expand `~`.

## 4. GNOME: install the Shell extension

Skip this section on KDE Plasma, Sway, Hyprland, and other compositors that
provide `zwlr_layer_shell_v1`; they render video on a GPU layer directly.

Either open the manager and use **Settings → GNOME desktop integration →
Install extension**, or copy it by hand:

```bash
mkdir -p ~/.local/share/gnome-shell/extensions
cp -r gnome-extension/iris-wallpaper@iris ~/.local/share/gnome-shell/extensions/
gnome-extensions enable iris-wallpaper@iris
```

Then **log out and back in once**. GNOME Shell loads extension code only at
login and never reloads changed files, so this step is required after every
install or update of the extension. Until then a video wallpaper either refuses
to start (fresh install) or runs with the old extension code (update).

Verify after logging back in:

```bash
gnome-extensions info iris-wallpaper@iris
```

It should print `State: ACTIVE` and the `version` from
`gnome-extension/iris-wallpaper@iris/metadata.json`. The manager's Settings
page shows the same information and says when a re-login is still pending.

What the extension does: the engine plays video in a GTK WebKit window titled
`IrisWallpaper:…`. The extension hides the parked source window off-screen and
mirrors it onto the Shell background actor with `Clutter.Clone` so it sits
behind desktop icons and appears in the overview. Without the extension the
window would be an ordinary window on top of the desktop.

## 5. Run

Launch **Lumora** from the app grid, or run `iris`. The manager starts
`iris-daemon` when the socket is down, restores the last wallpaper, and shows
the tray icon. Closing the window hides it; **Quit Manager** in the tray exits
the manager and leaves the engine running; **Stop Wallpaper** clears the
desktop.

To start the engine with every session, independent of the manager:

```bash
cp packaging/iris-daemon.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now iris-daemon
```

The unit runs `%h/.local/bin/iris-daemon` and restarts it on failure. Check it
with `systemctl --user status iris-daemon` and read its log with
`journalctl --user -u iris-daemon -f`.

Pick a wallpaper in **Library**, choose the target in the top-right display
menu, and press **Apply** or `Ctrl+Enter`. **Playlist** rotates a list on a
timer, **Displays** shows what each output is running, **Import** downloads a
direct image or video link, and **Settings** holds playback defaults, power
policy, and the GNOME integration card.

## 6. Update to a new build

```bash
git pull
cargo build --release -p iris-daemon
bun run tauri build --no-bundle
pkill -x iris-daemon            # or: systemctl --user stop iris-daemon
install -m 755 target/release/iris-daemon ~/.local/bin/iris-daemon
install -m 755 target/release/iris ~/.local/bin/iris
```

Then start the manager again, or `systemctl --user start iris-daemon`. If
`gnome-extension/` changed in the pull, reinstall the extension (section 4)
and log out and back in once; the manager's Settings page flags a version
mismatch between the bundled and the installed extension.

Keep the previous binaries if you want a quick rollback:

```bash
cp ~/.local/bin/iris ~/.local/bin/iris.prev
cp ~/.local/bin/iris-daemon ~/.local/bin/iris-daemon.prev
```

## 7. Where things live

| Path | Contents |
| --- | --- |
| `$XDG_RUNTIME_DIR/iris/iris.sock` | Engine IPC socket (`/tmp/iris-$UID.sock` when the variable is unset) |
| `$XDG_STATE_HOME/iris/active-wallpaper.json` | Wallpaper restored on the next engine start |
| `$XDG_STATE_HOME/iris/desktop-background.json` | GNOME background saved before Iris replaced it; restored by Stop Wallpaper |
| `%LOCALAPPDATA%\iris\state\original-wallpaper.txt` (Windows) | Windows desktop picture saved before the first apply; restored by Stop Wallpaper and by uninstall |
| `$XDG_STATE_HOME/iris/shell-extension` | Heartbeat stamp from the Shell extension, used only when `gdbus` is unavailable |
| `~/.local/share/gnome-shell/extensions/iris-wallpaper@iris` | The installed extension |
| `~/.config/iris` is not used | Manager settings live in the webview's local storage |

`$XDG_STATE_HOME` defaults to `~/.local/state`.

## 8. Troubleshooting

| Symptom | What to do |
| --- | --- |
| Sidebar says **Engine offline** | Run `iris-daemon` in a terminal and read the log. A second engine on the same socket, a missing library, or no Wayland session are the usual causes. Press **Retry** once it is up. |
| Apply says the Shell extension is not installed, disabled, or not running | Follow section 4. `gnome-extensions info iris-wallpaper@iris` tells you which case it is. "Not running" after an install means the re-login has not happened yet. |
| A video opens as a window above the desktop on GNOME | The session is still running an older extension build. Log out and back in, then apply again. |
| Video is silent | Check **Mute** and **Volume** in the inspector; they are sent with every Apply. |
| A still image works but scenes and `.pkg` files refuse on GNOME | Expected. GNOME has no layer-shell, so GPU scenes are not available there; images, video, GIF, and web wallpapers are. |
| The wallpaper pauses by itself | A fullscreen window or a game is in front and **Pause while another window is fullscreen** is on. |
| Nothing happens after `systemctl --user enable --now iris-daemon` | The unit binds to `graphical-session.target`; log in to a graphical session, then check `journalctl --user -u iris-daemon`. |

## 9. Windows

Windows is supported as a secondary platform. Build with the MSVC toolchain
(`cargo build --release -p iris-daemon` and `bun run tauri build`), keep
`iris-daemon.exe` next to `iris.exe`, and run `iris.exe`. Video and GIF play in
WebView2 inside a window that is parented behind the desktop icons; the
Windows 11 24H2 desktop layout is handled, and the engine recreates its
windows when Explorer restarts. No extension is needed.
