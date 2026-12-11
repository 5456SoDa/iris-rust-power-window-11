import { useCallback, useEffect, useState } from "react";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import {
  autostartStatus,
  daemonLogDir,
  defaultLibraryPath,
  errorText,
  gnomeExtensionStatus,
  installGnomeExtension,
  setAutostart,
} from "../api";
import {
  ACCENT_PRESETS,
  defaultSettings,
  isHexColour,
  type ManagerSettings,
  type ThemeMode,
} from "../settings";
import type { ExtensionStatus, ScaleMode } from "../types";
import { t, type Language } from "../i18n";
import { IconCheckCircle, IconFolder, IconRefresh, IconStop } from "./ui/Icons";
import { Badge, Button, SegmentedControl, Switch } from "./ui/Primitives";

interface SettingsPanelProps {
  settings: ManagerSettings;
  onChange: (next: ManagerSettings) => void;
  onNotify: (tone: "success" | "error" | "info", title: string, detail?: string) => void;
  daemonRunning: boolean;
  daemonBusy: boolean;
  onRestartDaemon: () => Promise<void>;
  onStopDaemon: () => Promise<void>;
}

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const SCALE_OPTIONS: { value: ScaleMode; label: string }[] = [
  { value: "fill", label: "Fill" },
  { value: "fit", label: "Fit" },
  { value: "stretch", label: "Stretch" },
  { value: "center", label: "Center" },
];

const RENDER_SCALE_PRESETS = [
  { label: "100%", value: 1 },
  { label: "75%", value: 0.75 },
  { label: "50%", value: 0.5 },
];

const GPU_OPTIONS: { value: ManagerSettings["gpuPreference"]; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "discrete", label: "Discrete" },
  { value: "integrated", label: "Integrated" },
];

const FPS_PRESETS = [
  { label: "Uncapped", value: "" },
  { label: "30", value: "30" },
  { label: "60", value: "60" },
  { label: "120", value: "120" },
  { label: "144", value: "144" },
];

const BATTERY_PRESETS = [
  { label: "15 fps", value: "15" },
  { label: "24 fps", value: "24" },
  { label: "30 fps", value: "30" },
  { label: "Same", value: "" },
];

const LANGUAGE_OPTIONS: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "th", label: "ไทย" },
];

export function SettingsPanel({
  settings,
  onChange,
  onNotify,
  daemonRunning,
  daemonBusy,
  onRestartDaemon,
  onStopDaemon,
}: SettingsPanelProps) {
  const [pathDraft, setPathDraft] = useState(settings.libraryPath);
  const [autostart, setAutostartState] = useState<boolean | null>(null);
  const [autostartBusy, setAutostartBusy] = useState(false);
  const [extStatus, setExtStatus] = useState<ExtensionStatus | null>(null);
  const [extBusy, setExtBusy] = useState(false);
  const [extError, setExtError] = useState<string | null>(null);

  useEffect(() => {
    setPathDraft(settings.libraryPath);
  }, [settings.libraryPath]);

  const refreshExtension = useCallback(async () => {
    setExtError(null);
    try {
      const status = await gnomeExtensionStatus();
      setExtStatus(status);
    } catch (err) {
      setExtError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void refreshExtension();
  }, [refreshExtension]);

  useEffect(() => {
    let active = true;
    autostartStatus()
      .then((value) => {
        if (active) setAutostartState(value);
      })
      .catch(() => {
        // Not supported on this platform: keep the section hidden.
        if (active) setAutostartState(null);
      });
    return () => {
      active = false;
    };
  }, []);

  async function onToggleAutostart(next: boolean) {
    setAutostartBusy(true);
    try {
      await setAutostart(next);
      setAutostartState(next);
      onNotify(
        "success",
        next ? "Engine starts at sign-in" : "Sign-in start turned off",
        next ? "The last wallpaper returns after you log in." : undefined,
      );
    } catch (err) {
      onNotify("error", "Could not change sign-in start", errorText(err));
    } finally {
      setAutostartBusy(false);
    }
  }

  async function onInstallExtension() {
    setExtBusy(true);
    setExtError(null);
    try {
      const status = await installGnomeExtension();
      setExtStatus(status);
      onNotify(
        "success",
        "GNOME Shell extension updated",
        status.needs_relogin
          ? "Log out and back in so GNOME loads the updated extension."
          : `Extension state: ${status.state}`,
      );
    } catch (err) {
      const msg = errorText(err);
      setExtError(msg);
      onNotify("error", "Extension installation failed", msg);
    } finally {
      setExtBusy(false);
    }
  }

  function patch(partial: Partial<ManagerSettings>) {
    onChange({ ...settings, ...partial });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-6">
      {/* Appearance & Workspace */}
      <section className="glass-panel rounded-[var(--radius-lg)] border p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">Appearance & Workspace</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Visual polarity and default local folder opened at launch.
            </p>
          </div>
          <SegmentedControl
            ariaLabel="Color theme"
            options={THEME_OPTIONS}
            value={settings.theme}
            onChange={(theme) => patch({ theme })}
          />
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">{t(settings.language, "settings.language")}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t(settings.language, "settings.languageHint")}
              </p>
            </div>
            <SegmentedControl
              ariaLabel="Language"
              options={LANGUAGE_OPTIONS}
              value={settings.language}
              onChange={(language) => patch({ language })}
            />
          </div>
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">{t(settings.language, "settings.accent")}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Applies to buttons, highlights and active items across the app.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {ACCENT_PRESETS.map((preset) => {
                const active = settings.accentColor === preset.value;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    title={preset.label}
                    aria-label={`${preset.label} accent`}
                    aria-pressed={active}
                    onClick={() => patch({ accentColor: preset.value })}
                    className={`size-6 rounded-full border-2 transition-transform hover:scale-110 ${
                      active ? "border-foreground" : "border-transparent"
                    }`}
                    style={{
                      background:
                        preset.value === "" ? "var(--iris-default-accent, #4c3fe0)" : preset.value,
                    }}
                  />
                );
              })}
              <label
                className="flex h-7 cursor-pointer items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-surface-1/70 px-2 text-xs text-muted-foreground hover:text-foreground"
                title="Pick any colour"
              >
                <input
                  type="color"
                  aria-label="Custom accent colour"
                  value={isHexColour(settings.accentColor) ? settings.accentColor : "#4c3fe0"}
                  onChange={(event) => patch({ accentColor: event.currentTarget.value })}
                  className="size-4 cursor-pointer border-0 bg-transparent p-0"
                />
                Custom
              </label>
            </div>
          </div>
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <label htmlFor="settings-library-path" className="block text-xs font-medium text-muted-foreground">
            Default library directory
          </label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <input
              id="settings-library-path"
              value={pathDraft}
              placeholder="Leave empty for system default wallpaper folder"
              onChange={(event) => setPathDraft(event.currentTarget.value)}
              spellCheck={false}
              className="h-9 min-w-[240px] flex-1 rounded-[var(--radius-sm)] border border-border bg-input px-3 font-mono text-xs text-foreground"
            />
            <Button
              variant="primary"
              size="md"
              onClick={async () => {
                try {
                  const picked = await openFolderDialog({
                    directory: true,
                    multiple: false,
                    title: "Choose a wallpaper folder",
                    defaultPath: settings.libraryPath || undefined,
                  });
                  if (typeof picked !== "string" || !picked) return;
                  setPathDraft(picked);
                  patch({ libraryPath: picked });
                  onNotify("success", "Library folder saved", picked);
                } catch (err) {
                  onNotify("error", "Could not open the folder picker", errorText(err));
                }
              }}
            >
              <IconFolder size={14} />
              <span>Browse</span>
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                patch({ libraryPath: pathDraft.trim() });
                onNotify("success", "Default library folder saved");
              }}
            >
              Save path
            </Button>
            <Button
              variant="outline"
              size="md"
              onClick={async () => {
                try {
                  const def = await defaultLibraryPath();
                  setPathDraft(def);
                  patch({ libraryPath: def });
                  onNotify("info", "Restored system library folder", def);
                } catch (err) {
                  onNotify("error", "Could not query default folder", errorText(err));
                }
              }}
            >
              Detect default
            </Button>
          </div>
        </div>
      </section>

      {/* Playback & Audio Defaults */}
      <section className="glass-panel space-y-5 rounded-[var(--radius-lg)] border p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">Playback defaults</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Applied whenever a wallpaper is sent to the compositor daemon.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">Default scaling</p>
            <SegmentedControl
              ariaLabel="Default scale mode"
              options={SCALE_OPTIONS}
              value={settings.scale}
              onChange={(scale) => patch({ scale })}
              size="md"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">Playback rate</span>
              <span className="tabular-nums font-mono font-medium text-foreground">
                {settings.rate}×
              </span>
            </div>
            <input
              type="range"
              aria-label="Default playback speed"
              min={0.25}
              max={2}
              step={0.25}
              value={Math.min(2, Math.max(0.25, settings.rate))}
              onChange={(event) => patch({ rate: Number(event.currentTarget.value) })}
              className="w-full accent-primary"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">Master volume</span>
              <span className="tabular-nums font-mono font-medium text-foreground">
                {settings.muted ? "Muted" : `${Math.round(settings.volume * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              aria-label="Default audio volume"
              min={0}
              max={1}
              step={0.05}
              disabled={settings.muted}
              value={settings.volume}
              onChange={(event) => patch({ volume: Number(event.currentTarget.value) })}
              className="w-full accent-primary disabled:opacity-40"
            />
          </div>
        </div>

        <div className="divide-y divide-border border-t border-border pt-2">
          <Switch
            label="Loop videos and animations"
            description="Restart media automatically when playback reaches the end"
            checked={settings.looping}
            onChange={(looping) => patch({ looping })}
          />
          <Switch
            label="Mute wallpaper audio"
            description="Silence embedded video or scene audio tracks"
            checked={settings.muted}
            onChange={(muted) => patch({ muted })}
          />
          <Switch
            label="Audio reactive spectrum (FFT)"
            description="Stream live system audio frequency bands to supported scenes"
            checked={settings.audioReactive}
            onChange={(audioReactive) => patch({ audioReactive })}
          />
        </div>
      </section>

      {/* Performance & Power Guardrails */}
      <section className="glass-panel space-y-5 rounded-[var(--radius-lg)] border p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">Performance & power policy</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Control GPU frame pacing and automatic suspension during fullscreen or gaming sessions.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <span className="block text-xs font-medium text-muted-foreground">Render scale</span>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {RENDER_SCALE_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => patch({ renderScale: preset.value })}
                  className={`h-8 rounded-[var(--radius-sm)] border px-2.5 tabular-nums text-xs font-medium transition-colors ${
                    settings.renderScale === preset.value
                      ? "border-primary bg-primary-tint text-primary-ink"
                      : "border-border bg-surface-1/70 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Render scale: the window covers the screen, the picture renders smaller.
            </p>
          </div>
          <div>
            <span className="block text-xs font-medium text-muted-foreground">GPU</span>
            <div className="mt-1.5">
              <SegmentedControl
                ariaLabel="GPU preference"
                options={GPU_OPTIONS}
                value={settings.gpuPreference}
                onChange={(gpuPreference) => patch({ gpuPreference })}
              />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Applies when the daemon opens its device. Auto prefers the discrete GPU.
            </p>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="settings-fps-cap" className="block text-xs font-medium text-muted-foreground">
              Frame rate cap (1–1000 or empty for uncapped)
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <input
                id="settings-fps-cap"
                inputMode="numeric"
                value={settings.fpsCap}
                placeholder="Uncapped"
                onChange={(event) => patch({ fpsCap: event.currentTarget.value })}
                className="h-8 w-24 rounded-[var(--radius-sm)] border border-border bg-input px-2.5 tabular-nums font-mono text-xs text-foreground"
              />
              {FPS_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => patch({ fpsCap: preset.value })}
                  className={`h-8 rounded-[var(--radius-sm)] border px-2.5 tabular-nums text-xs font-medium transition-colors ${
                    settings.fpsCap === preset.value
                      ? "border-primary bg-primary-tint text-primary-ink"
                      : "border-border bg-surface-1/70 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="settings-battery-fps" className="block text-xs font-medium text-muted-foreground">
              {t(settings.language, "settings.batteryFps")}
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <input
                id="settings-battery-fps"
                inputMode="numeric"
                value={settings.batteryFps}
                placeholder="Same"
                onChange={(event) => patch({ batteryFps: event.currentTarget.value })}
                className="h-8 w-24 rounded-[var(--radius-sm)] border border-border bg-input px-2.5 tabular-nums font-mono text-xs text-foreground"
              />
              {BATTERY_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => patch({ batteryFps: preset.value })}
                  className={`h-8 rounded-[var(--radius-sm)] border px-2.5 tabular-nums text-xs font-medium transition-colors ${
                    settings.batteryFps === preset.value
                      ? "border-primary bg-primary-tint text-primary-ink"
                      : "border-border bg-surface-1/70 text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-border border-t border-border pt-2">
          <Switch
            label={t(settings.language, "settings.batteryStatic")}
            description={t(settings.language, "settings.batteryStaticHint")}
            checked={settings.batteryStatic}
            onChange={(batteryStatic) => patch({ batteryStatic })}
          />
          <Switch
            label={t(settings.language, "settings.pauseFullscreen")}
            description={t(settings.language, "settings.pauseFullscreenHint")}
            checked={settings.pauseOnFullscreen}
            onChange={(pauseOnFullscreen) => patch({ pauseOnFullscreen })}
          />
          <Switch
            label={t(settings.language, "settings.pauseGame")}
            description={t(settings.language, "settings.pauseGameHint")}
            checked={settings.pauseOnGame}
            onChange={(pauseOnGame) => patch({ pauseOnGame })}
          />
        </div>
      </section>

      {/* GNOME Shell Wayland Extension Integration */}
      <section className="glass-panel space-y-4 rounded-[var(--radius-lg)] border p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {t(settings.language, "settings.gnome")}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Required on GNOME Wayland to anchor Iris wallpapers cleanly behind desktop icons and
              workspaces.
            </p>
          </div>
          {extStatus ? (
            <Badge
              tone={
                !extStatus.gnome
                  ? "neutral"
                  : extStatus.state.toLowerCase() === "active"
                    ? "success"
                    : extStatus.installed
                      ? "warning"
                      : "danger"
              }
              dot={extStatus.gnome}
            >
              {extStatus.gnome ? extStatus.state : "Not running GNOME"}
            </Badge>
          ) : null}
        </div>

        {extError ? (
          <p className="text-xs text-destructive">{extError}</p>
        ) : extStatus ? (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-border bg-surface-2/60 p-4 text-xs">
            <div className="grid gap-2 sm:grid-cols-3">
              <div>
                <span className="text-muted-foreground">Installed version</span>
                <p className="mt-0.5 tabular-nums font-mono font-medium text-foreground">
                  {extStatus.installed_version !== null
                    ? `v${extStatus.installed_version}`
                    : "Not installed"}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground">Bundled version</span>
                <p className="mt-0.5 tabular-nums font-mono font-medium text-foreground">
                  v{extStatus.bundled_version}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground">Status</span>
                <p className="mt-0.5 font-medium text-foreground">
                  {extStatus.needs_relogin
                    ? "Re-login required to activate"
                    : extStatus.installed
                      ? extStatus.state
                      : "Missing"}
                </p>
              </div>
            </div>

            <p className="break-all font-mono text-xs text-muted-foreground">
              {extStatus.path}
            </p>
            {extStatus.detail ? (
              <p className="text-muted-foreground">{extStatus.detail}</p>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Checking extension status...</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={extBusy}
            onClick={() => void onInstallExtension()}
          >
            <IconCheckCircle size={14} />
            <span>
              {extBusy
                ? "Installing..."
                : extStatus?.installed
                  ? "Reinstall / Update extension"
                  : "Install GNOME extension"}
            </span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={extBusy}
            onClick={() => void refreshExtension()}
          >
            <IconRefresh size={13} />
            <span>Refresh status</span>
          </Button>
        </div>
      </section>

      {autostart !== null ? (
        <section className="glass-panel space-y-4 rounded-[var(--radius-lg)] border p-6">
          <div>
            <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.autostart")}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(settings.language, "settings.autostartHint")}
            </p>
          </div>
          <Switch
            label={t(settings.language, "settings.autostartOn")}
            description={
              autostart
                ? "Listed in your sign-in entries. The last wallpaper returns a few seconds after you sign in."
                : "Off: no wallpaper starts by itself when you sign in."
            }
            checked={autostart}
            disabled={autostartBusy}
            onChange={(next) => void onToggleAutostart(next)}
          />
        </section>
      ) : null}

      {/* Engine Daemon Lifecycle & Local Reset */}
      <section className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-[var(--radius-lg)] border p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.daemon")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {daemonRunning
              ? t(settings.language, "settings.daemonRunning")
              : t(settings.language, "settings.daemonStopped")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void (async () => {
                  try {
                    const dir = await daemonLogDir();
                    await openPath(dir);
                  } catch (err) {
                    onNotify("error", "Could not open the log folder", errorText(err));
                  }
                })();
              }}
            >
              <IconFolder size={13} />
              <span>{t(settings.language, "settings.openLogs")}</span>
            </Button>
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={daemonBusy}
            onClick={() => void onRestartDaemon()}
          >
            <IconRefresh size={13} className={daemonBusy ? "animate-spin" : ""} />
            <span>{daemonRunning ? t(settings.language, "settings.restartDaemon") : t(settings.language, "settings.startDaemon")}</span>
          </Button>
          <Button
            variant="destructive"
            size="sm"
            disabled={!daemonRunning || daemonBusy}
            onClick={() => void onStopDaemon()}
          >
            <IconStop size={13} />
            <span>{t(settings.language, "settings.stopDaemon")}</span>
          </Button>
        </div>
      </section>

      <div className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border px-6 py-4">
        <div>
          <p className="text-sm font-medium text-foreground">{t(settings.language, "settings.reset")}</p>
          <p className="text-xs text-muted-foreground">
            {t(settings.language, "settings.resetHint")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            onChange({
              ...defaultSettings,
              favorites: settings.favorites,
              recent: settings.recent,
              playlist: settings.playlist,
            });
            onNotify("info", "Preferences reset to studio defaults");
          }}
        >{t(settings.language, "settings.resetButton")}</Button>
      </div>
    </div>
  );
}
