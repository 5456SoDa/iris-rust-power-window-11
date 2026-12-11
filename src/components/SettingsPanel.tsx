import { useCallback, useEffect, useState } from "react";
import { open as openFolderDialog } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import { getVersion } from "@tauri-apps/api/app";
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

const THEME_OPTIONS: { value: ThemeMode; labelKey: string }[] = [
  { value: "system", labelKey: "settings.themeSystem" },
  { value: "light", labelKey: "settings.themeLight" },
  { value: "dark", labelKey: "settings.themeDark" },
];

const SCALE_OPTIONS: { value: ScaleMode; labelKey: string }[] = [
  { value: "fill", labelKey: "scale.fill" },
  { value: "fit", labelKey: "scale.fit" },
  { value: "stretch", labelKey: "scale.stretch" },
  { value: "center", labelKey: "scale.center" },
];

const RENDER_SCALE_PRESETS = [
  { label: "100%", value: 1 },
  { label: "75%", value: 0.75 },
  { label: "50%", value: 0.5 },
];

const GPU_OPTIONS: { value: ManagerSettings["gpuPreference"]; labelKey: string }[] = [
  { value: "auto", labelKey: "settings.gpuAuto" },
  { value: "discrete", labelKey: "settings.gpuDiscrete" },
  { value: "integrated", labelKey: "settings.gpuIntegrated" },
];

const FPS_PRESETS = [
  { labelKey: "settings.uncapped", value: "" },
  { label: "30", value: "30" },
  { label: "60", value: "60" },
  { label: "120", value: "120" },
  { label: "144", value: "144" },
];

const BATTERY_PRESETS = [
  { label: "15 fps", value: "15" },
  { label: "24 fps", value: "24" },
  { label: "30 fps", value: "30" },
  { labelKey: "settings.same", value: "" },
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
  const [appVersion, setAppVersion] = useState<string | null>(null);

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

  useEffect(() => {
    getVersion()
      .then(setAppVersion)
      .catch(() => setAppVersion(null));
  }, []);

  async function onToggleAutostart(next: boolean) {
    setAutostartBusy(true);
    try {
      await setAutostart(next);
      setAutostartState(next);
      onNotify(
        "success",
        next ? t(settings.language, "settings.autoOn") : t(settings.language, "settings.autoOff"),
        next ? t(settings.language, "settings.autoOnHint") : undefined,
      );
    } catch (err) {
      onNotify("error", t(settings.language, "settings.autoChangeFailed"), errorText(err));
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
        t(settings.language, "settings.extUpdated"),
        status.needs_relogin
          ? t(settings.language, "settings.extReloginHint")
          : t(settings.language, "settings.extState", { state: status.state }),
      );
    } catch (err) {
      const msg = errorText(err);
      setExtError(msg);
      onNotify("error", t(settings.language, "settings.extInstallFailed"), msg);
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
            <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.appearance")}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(settings.language, "settings.appearanceHint")}
            </p>
          </div>
          <SegmentedControl
            ariaLabel={t(settings.language, "settings.themeLabel")}
            options={THEME_OPTIONS.map((o) => ({ value: o.value, label: t(settings.language, o.labelKey as never) }))}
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
                {t(settings.language, "settings.accentHint")}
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
                title={t(settings.language, "settings.pickColour")}
              >
                <input
                  type="color"
                  aria-label={t(settings.language, "settings.customAccent")}
                  value={isHexColour(settings.accentColor) ? settings.accentColor : "#4c3fe0"}
                  onChange={(event) => patch({ accentColor: event.currentTarget.value })}
                  className="size-4 cursor-pointer border-0 bg-transparent p-0"
                />
                {t(settings.language, "settings.custom")}
              </label>
            </div>
          </div>
        </div>

        <div className="mt-5 border-t border-border pt-4">
          <label htmlFor="settings-library-path" className="block text-xs font-medium text-muted-foreground">
            {t(settings.language, "settings.libraryDir")}
          </label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <input
              id="settings-library-path"
              value={pathDraft}
              placeholder={t(settings.language, "settings.libraryPlaceholder")}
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
                    title: t(settings.language, "settings.chooseFolder"),
                    defaultPath: settings.libraryPath || undefined,
                  });
                  if (typeof picked !== "string" || !picked) return;
                  setPathDraft(picked);
                  patch({ libraryPath: picked });
                  onNotify("success", t(settings.language, "settings.librarySaved"), picked);
                } catch (err) {
                  onNotify("error", t(settings.language, "settings.folderPickerFailed"), errorText(err));
                }
              }}
            >
              <IconFolder size={14} />
              <span>{t(settings.language, "settings.browse")}</span>
            </Button>
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                patch({ libraryPath: pathDraft.trim() });
                onNotify("success", t(settings.language, "settings.folderSaved"));
              }}
            >
              {t(settings.language, "settings.savePath")}
            </Button>
            <Button
              variant="outline"
              size="md"
              onClick={async () => {
                try {
                  const def = await defaultLibraryPath();
                  setPathDraft(def);
                  patch({ libraryPath: def });
                  onNotify("info", t(settings.language, "settings.defaultRestored"), def);
                } catch (err) {
                  onNotify("error", t(settings.language, "settings.defaultQueryFailed"), errorText(err));
                }
              }}
            >
              {t(settings.language, "settings.detectDefault")}
            </Button>
          </div>
        </div>
      </section>

      {/* Playback & Audio Defaults */}
      <section className="glass-panel space-y-5 rounded-[var(--radius-lg)] border p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.playbackTitle")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t(settings.language, "settings.playbackHint")}
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <p className="mb-1.5 text-xs font-medium text-muted-foreground">{t(settings.language, "settings.defaultScaling")}</p>
            <SegmentedControl
              ariaLabel={t(settings.language, "settings.scaleAria")}
              options={SCALE_OPTIONS.map((o) => ({ value: o.value, label: t(settings.language, o.labelKey as never) }))}
              value={settings.scale}
              onChange={(scale) => patch({ scale })}
              size="md"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="font-medium text-muted-foreground">{t(settings.language, "settings.rateLabel")}</span>
              <span className="tabular-nums font-mono font-medium text-foreground">
                {settings.rate}×
              </span>
            </div>
            <input
              type="range"
              aria-label={t(settings.language, "settings.rateAria")}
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
              <span className="font-medium text-muted-foreground">{t(settings.language, "settings.volumeLabel")}</span>
              <span className="tabular-nums font-mono font-medium text-foreground">
                {settings.muted ? t(settings.language, "settings.muted") : `${Math.round(settings.volume * 100)}%`}
              </span>
            </div>
            <input
              type="range"
              aria-label={t(settings.language, "settings.volumeAria")}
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
            label={t(settings.language, "settings.loop")}
            description={t(settings.language, "settings.loopHint")}
            checked={settings.looping}
            onChange={(looping) => patch({ looping })}
          />
          <Switch
            label={t(settings.language, "settings.mute")}
            description={t(settings.language, "settings.muteHint")}
            checked={settings.muted}
            onChange={(muted) => patch({ muted })}
          />
          <Switch
            label={t(settings.language, "settings.audioReactive")}
            description={t(settings.language, "settings.audioReactiveHint")}
            checked={settings.audioReactive}
            onChange={(audioReactive) => patch({ audioReactive })}
          />
        </div>
      </section>

      {/* Performance & Power Guardrails */}
      <section className="glass-panel space-y-5 rounded-[var(--radius-lg)] border p-6">
        <div>
          <h2 className="text-base font-semibold text-foreground">{t(settings.language, "settings.performanceTitle")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t(settings.language, "settings.performanceHint")}
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <span className="block text-xs font-medium text-muted-foreground">{t(settings.language, "settings.renderScale")}</span>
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
              {t(settings.language, "settings.renderScaleHint")}
            </p>
          </div>
          <div>
            <span className="block text-xs font-medium text-muted-foreground">{t(settings.language, "settings.gpu")}</span>
            <div className="mt-1.5">
              <SegmentedControl
                ariaLabel={t(settings.language, "settings.gpuAria")}
                options={GPU_OPTIONS.map((o) => ({ value: o.value, label: t(settings.language, o.labelKey as never) }))}
                value={settings.gpuPreference}
                onChange={(gpuPreference) => patch({ gpuPreference })}
              />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(settings.language, "settings.gpuHint")}
            </p>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="settings-fps-cap" className="block text-xs font-medium text-muted-foreground">
              {t(settings.language, "settings.fpsCapLabel")}
            </label>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <input
                id="settings-fps-cap"
                inputMode="numeric"
                value={settings.fpsCap}
                placeholder={t(settings.language, "settings.uncapped")}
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
                placeholder={t(settings.language, "settings.same")}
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

      {/* GNOME Shell Wayland Extension Integration. Linux + GNOME only: the
          section is hidden everywhere else, including Windows. */}
      {extStatus?.gnome ? (
      <section className="glass-panel space-y-4 rounded-[var(--radius-lg)] border p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {t(settings.language, "settings.gnome")}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(settings.language, "settings.gnomeHint")}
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
              {extStatus.gnome ? extStatus.state : t(settings.language, "settings.extNotGnome")}
            </Badge>
          ) : null}
        </div>

        {extError ? (
          <p className="text-xs text-destructive">{extError}</p>
        ) : extStatus ? (
          <div className="space-y-3 rounded-[var(--radius-md)] border border-border bg-surface-2/60 p-4 text-xs">
            <div className="grid gap-2 sm:grid-cols-3">
              <div>
                <span className="text-muted-foreground">{t(settings.language, "settings.extInstalled")}</span>
                <p className="mt-0.5 tabular-nums font-mono font-medium text-foreground">
                  {extStatus.installed_version !== null
                    ? `v${extStatus.installed_version}`
                    : t(settings.language, "settings.extNotInstalled")}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground">{t(settings.language, "settings.extBundled")}</span>
                <p className="mt-0.5 tabular-nums font-mono font-medium text-foreground">
                  v{extStatus.bundled_version}
                </p>
              </div>
              <div>
                <span className="text-muted-foreground">{t(settings.language, "settings.extStatus")}</span>
                <p className="mt-0.5 font-medium text-foreground">
                  {extStatus.needs_relogin
                    ? t(settings.language, "settings.extRelogin")
                    : extStatus.installed
                      ? extStatus.state
                      : t(settings.language, "settings.extMissing")}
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
          <p className="text-xs text-muted-foreground">{t(settings.language, "settings.extChecking")}</p>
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
                ? t(settings.language, "settings.extInstalling")
                : extStatus?.installed
                  ? t(settings.language, "settings.extReinstall")
                  : t(settings.language, "settings.extInstall")}
            </span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={extBusy}
            onClick={() => void refreshExtension()}
          >
            <IconRefresh size={13} />
            <span>{t(settings.language, "settings.extRefresh")}</span>
          </Button>
        </div>
      </section>
      ) : null}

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
                ? t(settings.language, "settings.autoListed")
                : t(settings.language, "settings.autoOffHint")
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
                    onNotify("error", t(settings.language, "settings.logsOpenFailed"), errorText(err));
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
            onNotify("info", t(settings.language, "settings.resetDone"));
          }}
        >{t(settings.language, "settings.resetButton")}</Button>
      </div>
      <p className="text-center text-xs text-muted-foreground">
        {t(settings.language, "settings.version")}
        {appVersion ? ` v${appVersion}` : ""}
      </p>
    </div>
  );
}
