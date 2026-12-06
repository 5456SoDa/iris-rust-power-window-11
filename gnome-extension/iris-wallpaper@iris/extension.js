import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as Workspace from 'resource:///org/gnome/shell/ui/workspace.js';
import * as WorkspaceThumbnail from 'resource:///org/gnome/shell/ui/workspaceThumbnail.js';

const TITLE = 'IrisWallpaper';
const STAMP = 'clone-background-4\n';

function windowTitle(win) {
    return String(win?.get_title?.() ?? win?.title ?? '');
}

function isWallpaperWindow(win) {
    return windowTitle(win).startsWith(TITLE);
}

function trace(line) {
    console.debug(`Iris wallpaper: ${line}`);
}

function stampPath() {
    return GLib.build_filenamev([GLib.get_user_state_dir(), 'iris', 'shell-extension']);
}

function rendererActorFor(monitor) {
    return global.get_window_actors().find(actor => {
        const win = actor.meta_window;
        return isWallpaperWindow(win) && (win.get_monitor?.() ?? 0) === monitor;
    }) ?? null;
}

function surfaceSourceFor(windowActor) {
    return windowActor?.get_first_child?.() ?? windowActor ?? null;
}

const WallpaperLayer = GObject.registerClass(
class WallpaperLayer extends Clutter.Actor {
    _init(backgroundActor, monitorIndex) {
        super._init({
            reactive: false,
            x_expand: true,
            y_expand: true,
            width: backgroundActor.width,
            height: backgroundActor.height,
        });
        this._monitor = monitorIndex ?? backgroundActor.monitor ?? 0;
        this._clone = null;
        this._sourceActor = null;
        this._childAddedId = 0;
        if (!backgroundActor.layout_manager)
            backgroundActor.layout_manager = new Clutter.BinLayout();
        backgroundActor.add_child(this);
        this.connect('destroy', () => this._detach());
        this.attach();
    }

    _detach() {
        if (this._sourceActor && this._childAddedId) {
            this._sourceActor.disconnect(this._childAddedId);
            this._childAddedId = 0;
        }
        this._sourceActor = null;
        if (this._clone) {
            this._clone.destroy();
            this._clone = null;
        }
    }

    attach() {
        const windowActor = rendererActorFor(this._monitor);
        if (!windowActor) {
            this._detach();
            return;
        }
        const source = surfaceSourceFor(windowActor);
        if (!source)
            return;
        if (this._clone && this._clone.source === source)
            return;

        this._detach();
        this._sourceActor = windowActor;
        this._childAddedId = windowActor.connect('child-added', () => {
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                if (this.get_stage())
                    this.attach();
                return GLib.SOURCE_REMOVE;
            });
        });

        this._clone = new Clutter.Clone({source, reactive: false});
        this._clone.connect('destroy', () => {
            this._clone = null;
        });
        source.connectObject('destroy', () => {
            this._detach();
        }, this);
        this.add_child(this._clone);
        trace(`cloned monitor ${this._monitor}`);
    }
});

export default class IrisWallpaperExtension extends Extension {
    enable() {
        this._enabled = true;
        this._layers = [];
        this._watchedActors = new Set();
        this._injection = new InjectionManager();

        try {
            const path = stampPath();
            GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
            GLib.file_set_contents(path, STAMP);
        } catch (error) {
            trace(`stamp failed: ${error}`);
        }

        this._created = global.display.connect('window-created', (_display, win) => {
            this._watch(win);
            GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                if (this._enabled)
                    this._watch(win);
                return GLib.SOURCE_REMOVE;
            });
        });

        this._injectBackground();
        this._hideFromSwitcherAndOverview();

        try {
            Main.layoutManager._updateBackgrounds();
        } catch (error) {
            trace(`background refresh failed: ${error}`);
        }

        for (const actor of global.get_window_actors())
            this._watch(actor.meta_window);

        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 1, () => {
            if (!this._enabled)
                return GLib.SOURCE_REMOVE;
            this._syncAll();
            return GLib.SOURCE_CONTINUE;
        });
        trace('enabled clone background');
    }

    disable() {
        this._enabled = false;
        if (this._created) {
            global.display.disconnect(this._created);
            this._created = 0;
        }
        if (this._timer) {
            GLib.source_remove(this._timer);
            this._timer = 0;
        }

        try {
            const path = stampPath();
            if (GLib.file_test(path, GLib.FileTest.EXISTS))
                GLib.unlink(path);
        } catch (error) {
            trace(`stamp cleanup failed: ${error}`);
        }

        for (const actor of global.get_window_actors()) {
            if (isWallpaperWindow(actor.meta_window)) {
                actor.remove_clip();
                actor.reactive = true;
            }
        }
        this._watchedActors.clear();
        this._injection.clear();
        for (const layer of this._layers)
            layer.destroy();
        this._layers = [];

        try {
            Main.layoutManager._updateBackgrounds();
        } catch (error) {
            trace(`background restore failed: ${error}`);
        }
    }

    _injectBackground() {
        const layers = this._layers;
        this._injection.overrideMethod(
            Background.BackgroundManager.prototype,
            '_createBackgroundActor',
            original => {
                return function () {
                    const backgroundActor = original.call(this);
                    try {
                        const layer = new WallpaperLayer(backgroundActor, this._monitorIndex);
                        layers.push(layer);
                        layer.connect('destroy', () => {
                            const index = layers.indexOf(layer);
                            if (index >= 0)
                                layers.splice(index, 1);
                        });
                    } catch (error) {
                        log(`Iris wallpaper layer: ${error}`);
                    }
                    return backgroundActor;
                };
            });
    }

    _hideFromSwitcherAndOverview() {
        this._injection.overrideMethod(Meta.Display.prototype, 'get_tab_list', original => {
            return function (type, workspace) {
                const windows = original.apply(this, [type, workspace]);
                return windows.filter(win => !isWallpaperWindow(win));
            };
        });

        this._injection.overrideMethod(Workspace.Workspace.prototype, '_isOverviewWindow', original => {
            return function (win) {
                if (isWallpaperWindow(win))
                    return false;
                return original.call(this, win);
            };
        });

        this._injection.overrideMethod(
            WorkspaceThumbnail.WorkspaceThumbnail.prototype,
            '_isOverviewWindow',
            original => {
                return function (win) {
                    const metaWin = win?.get_meta_window?.() ?? win;
                    if (isWallpaperWindow(metaWin))
                        return false;
                    return original.call(this, win);
                };
            });
    }

    _watch(win) {
        if (!this._enabled || !win || !isWallpaperWindow(win))
            return;

        if (!win._irisWatch) {
            win._irisWatch = true;
            win.connect('shown', () => {
                this._embed(win);
            });
            win.connect('raised', () => {
                this._embed(win);
            });
            win.connect('notify::title', () => {
                this._embed(win);
            });
        }
        this._embed(win);
    }

    _syncAll() {
        for (const actor of global.get_window_actors()) {
            const win = actor.meta_window;
            if (isWallpaperWindow(win))
                this._embed(win);
        }
        for (const layer of this._layers)
            layer.attach();
    }

    _embed(win) {
        try {
            if (!this._enabled || !isWallpaperWindow(win))
                return;

            // Keep the window sticky on every workspace and aligned to its output
            // within valid compositor bounds so Wayland frame pacing remains active.
            if (typeof win.stick === 'function' && !win.is_on_all_workspaces?.())
                win.stick();

            const index = win.get_monitor?.() ?? 0;
            const monitors = Main.layoutManager.monitors ?? [];
            const monitor = monitors[index] ?? Main.layoutManager.primaryMonitor;
            if (monitor) {
                const rect = win.get_frame_rect?.();
                if (!rect || rect.x !== monitor.x || rect.y !== monitor.y ||
                    rect.width !== monitor.width || rect.height !== monitor.height) {
                    win.move_resize_frame(false, monitor.x, monitor.y, monitor.width, monitor.height);
                }
            }

            if (typeof win.lower === 'function')
                win.lower();

            // Clip the MetaWindowActor in global.window_group so only the
            // Clutter.Clone inside Main.layoutManager._backgroundGroup renders,
            // keeping desktop icons, top bar, and all app windows unobstructed.
            const actor = win.get_compositor_private?.();
            if (actor) {
                actor.reactive = false;
                actor.set_clip(0, 0, 0, 0);
                if (!this._watchedActors.has(actor)) {
                    this._watchedActors.add(actor);
                    actor.connect('destroy', () => {
                        this._watchedActors.delete(actor);
                    });
                    actor.connect('first-frame', () => {
                        if (this._enabled) {
                            actor.set_clip(0, 0, 0, 0);
                            for (const layer of this._layers)
                                layer.attach();
                        }
                    });
                }
            }

            for (const layer of this._layers)
                layer.attach();
        } catch (error) {
            trace(`embed failed: ${error}`);
        }
    }
}
