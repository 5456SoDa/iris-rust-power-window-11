# Platforms

The current release supports Linux and Windows. macOS has no wallpaper backend. The
daemon returns an unsupported error there.

## Linux desktop support, in one page

Lumora draws on the Wayland layer-shell. Nothing else is the same path.

| Desktop | Animated wallpaper | What you must do |
| --- | --- | --- |
| KDE Plasma (Wayland) | Yes, direct (`zwlr_layer_shell_v1`) | Nothing extra. |
| Hyprland | Yes, direct | Nothing extra. |
| Sway and other wlroots compositors | Yes, direct | Nothing extra. |
| GNOME on Wayland | Stills direct; video, GIF and web need the bundled Shell extension | Install `iris-wallpaper@iris` from **Settings -> GNOME Shell Wayland integration**, then log out and back in once. |
| GNOME on X11 | No | Impossible for any live wallpaper tool: X11 has no background layer protocol. Use a still image. |
| Any X11 session (XFCE, MATE, Cinnamon, ...) | No | Same reason. Log in to a Wayland session, or use a still image. |

There is no X11 backend and none is planned. On X11 the manager still
opens, but Apply returns an unsupported error instead of drawing a window
above your desktop.

Scenes and `.pkg` files need a GPU layer. On GNOME Wayland they are not
available; images, video, GIF and web wallpapers are. On X11 nothing
animated is available.

Wallpaper Engine `.pkg` files are a third party format. Lumora only opens
`.pkg` files you already have on your own disk. It never ships, downloads,
or redistributes them, and no sample `.pkg` is included in this
repository. Opening a file you own is your decision; Lumora's own scene
format is the directory scene (see the `iris-scene` crate).

## Support matrix

| Capability | Linux | Windows |
| --- | --- | --- |
| Still image and `.pkg` preview | Yes | Yes |
| Scene graph and particles | Yes | Yes |
| Video and GIF | FFmpeg on a GPU layer when layer-shell exists; otherwise the Shell extension | Media Foundation (NV12) and `image` GIF into wgpu surfaces |
| Audio spectrum | cpal capture | WASAPI loopback into the same engine |
| Web wallpaper | WebKitGTK via `wry` | WebView2 via `wry` |
| Desktop placement | `zwlr_layer_shell_v1` background layer | WorkerW behind the icons |
| Fullscreen probe | Sway IPC (`SWAYSOCK`) | Foreground window versus the monitor |
| Battery | sysfs `BAT*` and `AC`/`ADP` | `GetSystemPowerStatus` |
| IPC | Unix socket | Named pipe |
| Checked target | `x86_64-unknown-linux-gnu` | `x86_64-pc-windows-gnu` |

A compositor without `zwlr_layer_shell_v1` cannot host a GPU wallpaper. GNOME
is in that group. A still image is applied with `gsettings` on
`org.gnome.desktop.background`, including the dark-mode URI. Clear restores
the values saved in `$XDG_STATE_HOME/iris/desktop-background.json`. X11
sessions have no such fallback: the daemon refuses animated wallpapers
there because there is no layer to draw on.

Video and GIF are not opened as a borderless window. The daemon stages the
file in a per-monitor directory and creates a GTK surface titled
`IrisWallpaper:x,y,w,h` only after the Shell extension
`gnome-extension/iris-wallpaper@iris` has written `clone-background-3` to
`$XDG_STATE_HOME/iris/shell-extension`. The extension clones that surface onto
the Shell background actor, behind other windows. Shell imports an extension
once per login, so a newly installed copy stays idle until the next login. Until
the stamp file exists, apply returns unsupported and does not create a window.
Scenes still need layer-shell.

On `zwlr_layer_shell_v1` compositors (Sway, Hyprland, KDE), animated `.gif`
files are routed through `iris-video` (FFmpeg) so they animate on the GPU
layer, falling back to a still image if FFmpeg cannot open the file.

An HTML wallpaper (`type: web`) still opens a GTK webview. On Wayland the
desktop type hint is advisory and the compositor chooses the position.

On Windows, each monitor owns its own video decoder and draws video or GIF
frames into a wgpu surface on a `DesktopWindow` reparented onto the `WorkerW`
behind the desktop icons (supporting both top-level `WorkerW` and Windows 11
24H2+ child-of-`Progman` layouts, with Per-Monitor V2 DPI awareness and
`TaskbarCreated` re-attachment on Explorer restart). A shell that never creates
the WorkerW logs an injection warning and leaves the window borderless.

## Linux present loop

`iris-backend-wayland` connects once, enumerates outputs, and creates one
layer per assigned monitor. Frame callbacks carry the presentation timestamp.
The daemon:

1. Applies fullscreen and battery policy.
2. Skips the draw when the effective FPS cap has not elapsed.
3. Draws the still, the video planes, or the scene.
4. Commits and queues the next `wl_surface.frame` only while the slot is playing.

Hotplug uses the same session. An output that disappears drops its slot. A new
output receives the broadcast wallpaper when the last apply targeted every
monitor.

## Windows present loop

The daemon runs a current-thread Tokio runtime. Every tick drains the window
queue, applies policy, and presents each GPU slot. WASAPI loopback runs on its
own thread and pushes samples into the scene audio engine. `cpal` is not opened
on Windows. The capture stream is intentionally not stored in a lock: `cpal`
streams are not `Sync`.

`WM_DISPLAYCHANGE` refreshes the monitor list. Stale device names lose their
slots. A broadcast apply fills new monitors.

## Web placement

The document URL is `iris://wallpaper/index.html`, or `iris://wallpaper/{file}`
when `project.json` names a safe relative `file`. WebView2 rewrites that
scheme internally. The protocol handler still sees the `iris://` form.

Each webview gets its own `wry` data directory under the temp dir so two
instances can register the `iris` scheme. The directory is left in temp for
the life of the process.

Linux pumps GTK with `gtk::main_iteration_do(false)`, at most 32 iterations
per 16 ms tick, and only after a webview has initialized GTK. Windows relies
on the existing `PeekMessageW` pump.

## GPU backends

The wgpu instance uses DX12 or Vulkan on Windows, and Vulkan or GL elsewhere.
That selection is shared by every surface on the device.

## Logging and class names

The Win32 wallpaper class is `IrisWallpaper`. The fullscreen probe skips that
class so the wallpaper does not pause itself. Webviews use the webview's own
window class. They are created without activation and, on Linux, without
accepting focus.
