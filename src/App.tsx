import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  advancePlaylist,
  errorText,
  getPlaylist,
  inspectPackage,
  setPlaylist,
  setPointer,
} from "./api";
import { DisplaySelector } from "./components/DisplaySelector";
import { DropOverlay } from "./components/DropOverlay";
import { ImportLink } from "./components/ImportLink";
import { InspectorPanel } from "./components/InspectorPanel";
import { LibraryView } from "./components/LibraryView";
import { NowPlayingBar } from "./components/NowPlayingBar";
import { PlaylistPanel } from "./components/PlaylistPanel";
import { SettingsPanel } from "./components/SettingsPanel";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { Sidebar } from "./components/Sidebar";
import { ToastStack } from "./components/ToastStack";
import { TopBar } from "./components/TopBar";
import { Button, ErrorBanner } from "./components/ui/Primitives";
import { useDaemon } from "./hooks/useDaemon";
import { useToasts } from "./hooks/useToasts";
import { useWallpaper } from "./hooks/useWallpaper";
import { t } from "./i18n";
import {
  isHexColour,
  loadSettings,
  mixColour,
  onAccent,
  readableAccent,
  rememberWallpaper,
  saveSettings,
  toggleSaved,
  type ManagerSettings,
  type SavedWallpaper,
  type ThemeMode,
} from "./settings";
import type {
  Inspection,
  MonitorTarget,
  PageId,
  PlaylistStatus,
  WallpaperConfig,
} from "./types";
import {
  isPlayableKind,
  sourceFor,
  targetLabel,
  wallpaperForTarget,
} from "./types";

const PAGE_SHORTCUTS: PageId[] = ["library", "displays", "playlist", "import", "settings"];

function parseOptionalFps(value: string, label: string, lang: Parameters<typeof t>[0] = "en"): number | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 1000) {
    throw new Error(t(lang, "app.fpsError", { label }));
  }
  return parsed;
}

// A still image or a scene does not read the mute flag. Only a video or a GIF
// page carries its own volume, so only those need a reload to change it.
function needsReloadForAudio(kind: string, path: string): boolean {
  return kind === "video" || (kind === "image" && /\.gif$/i.test(path));
}

function savedFromInspection(item: { path: string; kind: string; title: string }): SavedWallpaper {
  return { path: item.path, kind: item.kind, title: item.title || item.path };
}

function App() {
  const daemon = useDaemon();
  const wallpaper = useWallpaper();
  const toasts = useToasts();

  const [page, setPage] = useState<PageId>("library");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [settings, setSettings] = useState<ManagerSettings>(() => loadSettings());
  const [scope, setScope] = useState<MonitorTarget>({ kind: "all" });
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number | null>(null);

  const pointerAt = useRef(0);
  const playlistCurrentRef = useRef<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const scopeRef = useRef(scope);
  scopeRef.current = scope;

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === "dark") {
      root.classList.add("dark");
      return;
    }
    if (settings.theme === "light") {
      root.classList.remove("dark");
      return;
    }
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => root.classList.toggle("dark", query.matches);
    apply();
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [settings.theme]);

  // The accent lives in CSS variables, so one override restyles every control.
  // Labels use `--primary-ink`: the accent moved until it reads on the current
  // theme, so a dark pick cannot make text hard to read.
  useEffect(() => {
    const root = document.documentElement;
    const accent = settings.accentColor;
    const derived = [
      "--primary",
      "--primary-hover",
      "--primary-tint",
      "--primary-ink",
      "--primary-foreground",
      "--ring",
      "--accent",
      "--accent-foreground",
    ];

    const apply = () => {
      if (!isHexColour(accent)) {
        for (const name of derived) root.style.removeProperty(name);
        return;
      }
      const dark = root.classList.contains("dark");
      const surface = dark ? "#181b21" : "#f7f8fb";
      const ink = readableAccent(accent, surface);
      root.style.setProperty("--primary", accent);
      root.style.setProperty(
        "--primary-hover",
        mixColour(accent, dark ? "#ffffff" : "#000000", 0.15),
      );
      root.style.setProperty(
        "--primary-tint",
        `color-mix(in oklab, ${accent} ${dark ? 18 : 14}%, transparent)`,
      );
      root.style.setProperty("--primary-ink", ink);
      root.style.setProperty("--primary-foreground", onAccent(accent));
      root.style.setProperty("--ring", ink);
      root.style.setProperty("--accent", `color-mix(in oklab, ${accent} 16%, transparent)`);
      root.style.setProperty("--accent-foreground", ink);
    };

    apply();
    if (settings.theme !== "system") return;
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, [settings.accentColor, settings.theme]);

  const updateSettings = useCallback((partial: Partial<ManagerSettings>) => {
    setSettings((current) => ({ ...current, ...partial }));
  }, []);

  const cycleTheme = useCallback(() => {
    const order: ThemeMode[] = ["system", "light", "dark"];
    setSettings((current) => {
      const idx = order.indexOf(current.theme);
      const next = order[(idx + 1) % order.length] ?? "system";
      return { ...current, theme: next };
    });
  }, []);

  const buildConfig = useCallback(
    (
      item: SavedWallpaper,
      target: MonitorTarget,
      active: ManagerSettings,
    ): WallpaperConfig | null => {
      const source = sourceFor(item.kind, item.path);
      if (!source) return null;
      let fps: number | null;
      let battery: number | null;
      try {
        fps = parseOptionalFps(active.fpsCap, t(active.language, "app.fpsLabel"), active.language);
        battery = parseOptionalFps(active.batteryFps, t(active.language, "app.batteryLabel"), active.language);
      } catch {
        return null;
      }
      return {
        id: `local:${item.path}`,
        source,
        target,
        playback: { rate: active.rate, looping: active.looping, muted: active.muted },
        audio_reactive: active.audioReactive,
        volume: active.volume,
        fps_cap: fps,
        scale: active.scale,
        pause_on_fullscreen: active.pauseOnFullscreen,
        pause_on_game: active.pauseOnGame,
        battery_fps: battery,
        render_scale: active.renderScale,
        battery_static: active.batteryStatic,
        gpu_preference: active.gpuPreference,
      };
    },
    [],
  );

  const applySaved = useCallback(
    async (
      item: SavedWallpaper,
      target: MonitorTarget = scopeRef.current,
      active: ManagerSettings = settingsRef.current,
    ) => {
      const config = buildConfig(item, target, active);
      if (!config) {
        toasts.push("error", t(settingsRef.current.language, "app.unsupported"), t(settingsRef.current.language, "app.unsupportedHint"));
        return;
      }

      setSettings((current) => ({
        ...current,
        recent: rememberWallpaper(current.recent, item, 12),
      }));

      try {
        await wallpaper.apply(target, config);
        await daemon.refresh();
        toasts.push(
          "success",
          t(settingsRef.current.language, "app.applied"),
          `${item.title} ${t(settingsRef.current.language, "app.onTarget", { target: targetLabel(target, settingsRef.current.language) })}`,
        );
      } catch (err) {
        toasts.push("error", t(settingsRef.current.language, "app.applyFailed"), errorText(err));
      }
    },
    [buildConfig, daemon, toasts, wallpaper],
  );

  const applyOne = useCallback(
    async (item: SavedWallpaper, target?: MonitorTarget) => {
      setSettings((current) => ({ ...current, playlistEnabled: false }));
      await applySaved(item, target);
    },
    [applySaved],
  );

  const onApplyInspected = useCallback(async () => {
    if (!inspection) {
      toasts.push("info", t(settingsRef.current.language, "app.selectFirst"));
      return;
    }
    if (!isPlayableKind(inspection.kind)) {
      toasts.push("info", t(settingsRef.current.language, "app.openFolderPlayable"));
      return;
    }
    await applyOne(savedFromInspection(inspection));
  }, [applyOne, inspection, toasts]);

  // The daemon owns the playlist timer; the UI only asks it to advance and
  // polls its status for the visible countdown.
  const playNext = useCallback(async () => {
    if (settingsRef.current.playlist.length === 0) return;
    try {
      await advancePlaylist();
      await daemon.refresh();
    } catch (err) {
      toasts.push("error", t(settingsRef.current.language, "app.playlistAdvanceFailed"), errorText(err));
    }
  }, [daemon, toasts]);

  // Push the current playlist (with playback settings baked into each item)
  // to the daemon whenever it or the target scope changes.
  useEffect(() => {
    if (!daemon.running) return;
    const intervalSec = Math.max(
      5,
      settings.playlistSeconds || settings.playlistMinutes * 60,
    );
    const items = settings.playlist
      .map((item) => buildConfig(item, scope, settings))
      .filter((item): item is WallpaperConfig => item !== null);
    let cancelled = false;
    void setPlaylist(scope, items, intervalSec, settings.shufflePlaylist, settings.playlistEnabled)
      .then((status: PlaylistStatus) => {
        if (cancelled) return;
        playlistCurrentRef.current = status.current_id;
        setCountdownSeconds(status.next_in_secs);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    buildConfig,
    daemon.running,
    scope,
    settings.playlist,
    settings.playlistEnabled,
    settings.playlistSeconds,
    settings.playlistMinutes,
    settings.shufflePlaylist,
    settings.rate,
    settings.looping,
    settings.muted,
    settings.volume,
    settings.scale,
    settings.fpsCap,
    settings.batteryFps,
    settings.pauseOnFullscreen,
    settings.pauseOnGame,
    settings.renderScale,
    settings.batteryStatic,
    settings.gpuPreference,
    settings.audioReactive,
  ]);

  // Poll the daemon playlist status for the countdown display.
  useEffect(() => {
    if (!daemon.running || !settings.playlistEnabled || settings.playlist.length === 0) {
      setCountdownSeconds(null);
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const status = await getPlaylist();
        if (cancelled) return;
        setCountdownSeconds(status.next_in_secs);
        if (status.current_id !== playlistCurrentRef.current) {
          playlistCurrentRef.current = status.current_id;
          await daemon.refresh();
        }
      } catch {
        // Daemon went away; the offline banner already explains it.
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [daemon, daemon.running, settings.playlistEnabled, settings.playlist.length]);

  const handlePauseTarget = useCallback(
    async (target: MonitorTarget, paused: boolean) => {
      try {
        await wallpaper.pause(target, paused);
        await daemon.refresh();
        toasts.push(
          "info",
          paused ? t(settings.language, "app.pausedToast") : t(settings.language, "app.resumedToast"),
          targetLabel(target, settings.language),
        );
      } catch (err) {
        toasts.push(
          "error",
          paused ? t(settings.language, "app.pauseFailed") : t(settings.language, "app.resumeFailed"),
          errorText(err),
        );
      }
    },
    [daemon, toasts, wallpaper],
  );

  const handleClearTarget = useCallback(
    async (target: MonitorTarget) => {
      try {
        await wallpaper.clear(target);
        await daemon.refresh();
        toasts.push("info", t(settings.language, "app.clearedToast"), targetLabel(target, settings.language));
      } catch (err) {
        toasts.push("error", t(settings.language, "app.clearFailed"), errorText(err));
      }
    },
    [daemon, toasts, wallpaper],
  );

  const handleDropPaths = useCallback(
    async (paths: string[]) => {
      const first = paths[0];
      if (!first) return;
      try {
        const info = await inspectPackage(first);
        setInspection(info);
        setPage("library");
        toasts.push("success", t(settings.language, "app.droppedLoaded"), info.title);
      } catch (err) {
        toasts.push("error", t(settings.language, "app.droppedFailed"), errorText(err));
      }
    },
    [toasts],
  );

  const scopeStatus = useMemo(
    () => wallpaperForTarget(scope, daemon.wallpapers),
    [scope, daemon.wallpapers],
  );

  const activePath = scopeStatus
    ? scopeStatus.id.startsWith("local:")
      ? scopeStatus.id.slice(6)
      : scopeStatus.id
    : null;

  const activeSavedMatch = useMemo(() => {
    if (!activePath) return null;
    if (inspection?.path === activePath && isPlayableKind(inspection.kind)) {
      return savedFromInspection(inspection);
    }
    return (
      settings.recent.find((item) => item.path === activePath) ??
      settings.favorites.find((item) => item.path === activePath) ??
      settings.playlist.find((item) => item.path === activePath) ??
      null
    );
  }, [activePath, inspection, settings.favorites, settings.playlist, settings.recent]);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !settingsRef.current.muted;
    const nextSettings = { ...settingsRef.current, muted: nextMuted };
    setSettings(nextSettings);
    if (
      activeSavedMatch &&
      daemon.running &&
      needsReloadForAudio(activeSavedMatch.kind, activeSavedMatch.path)
    ) {
      void applySaved(activeSavedMatch, scopeRef.current, nextSettings);
    }
  }, [activeSavedMatch, applySaved, daemon.running]);

  const handleRestartDaemon = useCallback(async () => {
    if (daemon.running) {
      await daemon.stop();
    }
    const ok = await daemon.reconnect();
    toasts.push(
      ok ? "success" : "error",
      ok ? t(settingsRef.current.language, "app.daemonReady") : t(settingsRef.current.language, "app.daemonStartFailed"),
      ok ? undefined : daemon.error ?? t(settingsRef.current.language, "app.daemonEnsure"),
    );
  }, [daemon, toasts]);

  const handleStopDaemon = useCallback(async () => {
    const ok = await daemon.stop();
    toasts.push(
      ok ? "info" : "error",
      ok ? t(settingsRef.current.language, "app.daemonStoppedToast") : t(settingsRef.current.language, "app.daemonStopFailed"),
      ok ? undefined : daemon.error ?? undefined,
    );
  }, [daemon, toasts]);

  // Global keyboard shortcuts
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target;
      const isEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        (target instanceof HTMLElement && target.isContentEditable);

      if ((event.metaKey || event.ctrlKey) && event.key >= "1" && event.key <= "5") {
        event.preventDefault();
        const nextPage = PAGE_SHORTCUTS[Number(event.key) - 1];
        if (nextPage) setPage(nextPage);
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void onApplyInspected();
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.key === "ArrowRight") {
        event.preventDefault();
        playNext();
        return;
      }

      if (isEditable) return;

      if (event.key === "/") {
        event.preventDefault();
        setPage("library");
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
        return;
      }

      if (event.key === "?") {
        event.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (
        event.key === " " &&
        !(target instanceof HTMLButtonElement) &&
        !(target instanceof HTMLAnchorElement) &&
        scopeStatus
      ) {
        event.preventDefault();
        void handlePauseTarget(scope, scopeStatus.state !== "paused");
      }
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handlePauseTarget, onApplyInspected, playNext, scope, scopeStatus]);

  const canApply =
    Boolean(inspection) && inspection !== null && isPlayableKind(inspection.kind);

  const inspectedSaved = inspection ? savedFromInspection(inspection) : null;
  const isInspectedFav = Boolean(
    inspection && settings.favorites.some((item) => item.path === inspection.path),
  );
  const isInspectedInPlaylist = Boolean(
    inspection && settings.playlist.some((item) => item.path === inspection.path),
  );
  const isInspectedActiveOnScope = Boolean(
    inspection && activePath && inspection.path === activePath,
  );

  return (
    <div
      className="studio-ambient flex h-full bg-background text-foreground"
      onPointerMove={(event) => {
        const now = performance.now();
        if (now - pointerAt.current < 50) return;
        pointerAt.current = now;
        const bounds = event.currentTarget.getBoundingClientRect();
        void setPointer(event.clientX - bounds.left, event.clientY - bounds.top).catch(() => {});
      }}
    >
      <Sidebar
        page={page}
        onSelectPage={setPage}
        collapsed={settings.sidebarCollapsed}
        onToggleCollapse={() =>
          updateSettings({ sidebarCollapsed: !settings.sidebarCollapsed })
        }
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        daemonRunning={daemon.running}
        reconnecting={daemon.reconnecting}
        onReconnect={async () => {
          const ok = await daemon.reconnect();
          toasts.push(
            ok ? "success" : "error",
            ok ? t(settings.language, "app.connectedToast") : t(settings.language, "app.daemonUnreachable"),
            ok ? undefined : daemon.error ?? t(settings.language, "app.daemonEnsure"),
          );
        }}
        displayCount={daemon.monitors.length}
        playlistCount={settings.playlist.length}
        playlistActive={settings.playlistEnabled && settings.playlist.length > 0}
        theme={settings.theme}
        language={settings.language}
        onCycleTheme={cycleTheme}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          page={page}
          monitors={daemon.monitors}
          scope={scope}
          onChangeScope={setScope}
          telemetry={daemon.telemetry}
          canApply={canApply}
          applyPending={wallpaper.pending}
          onApply={() => void onApplyInspected()}
          onOpenMobileNav={() => setMobileNavOpen(true)}
          onOpenDisplays={() => setPage("displays")}
          language={settings.language}
        />

        <main className="scroll-stable min-h-0 flex-1 overflow-y-auto px-4 py-5 lg:px-6">
          {!daemon.loading && (!daemon.running || daemon.error) ? (
            <div className="mb-5">
              <ErrorBanner
                title={t(settings.language, "app.daemonOfflineTitle")}
                message={
                  daemon.error ??
                  t(settings.language, "app.daemonOfflineMsg")
                }
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={daemon.reconnecting}
                    onClick={() => void daemon.reconnect()}
                  >
                    {daemon.reconnecting ? t(settings.language, "app.connecting") : t(settings.language, "app.reconnectDaemon")}
                  </Button>
                }
              />
            </div>
          ) : null}

          {page === "library" ? (
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
              <LibraryView
                language={settings.language}
                selectedPath={inspection?.path ?? null}
                initialPath={settings.libraryPath}
                favorites={settings.favorites}
                activeWallpapers={daemon.wallpapers}
                viewMode={settings.libraryViewMode}
                onChangeViewMode={(libraryViewMode) => updateSettings({ libraryViewMode })}
                onInspect={(next) => setInspection(next)}
                onApplyEntry={(entry) => {
                  if (!isPlayableKind(entry.kind)) return;
                  void applyOne({ path: entry.path, kind: entry.kind, title: entry.name });
                }}
                onToggleFavorite={(entry) => {
                  const saved: SavedWallpaper = {
                    path: entry.path,
                    kind: entry.kind,
                    title: entry.name,
                  };
                  setSettings((current) => ({
                    ...current,
                    favorites: toggleSaved(current.favorites, saved),
                  }));
                }}
                onFolderChange={(path) => updateSettings({ libraryPath: path })}
                onStartSlideshow={(items, everySeconds) => {
                  const playlist = items.map((entry) => ({
                    path: entry.path,
                    kind: entry.kind,
                    title: entry.name,
                  }));
                  setSettings((current) => ({
                    ...current,
                    playlist,
                    playlistEnabled: true,
                    playlistSeconds: everySeconds,
                    playlistMinutes: Math.max(1, Math.round(everySeconds / 60)),
                  }));
                  const first = playlist[0];
                  if (first) void applySaved(first);
                  toasts.push(
                    "success",
                    t(settings.language, "app.slideshowStarted"),
                    t(settings.language, "app.slideshowHint", { count: playlist.length, secs: everySeconds }),
                  );
                }}
                applyPending={wallpaper.pending}
                searchInputRef={searchInputRef}
              />

              <div className="xl:sticky xl:top-5">
                <InspectorPanel
                  inspection={inspection}
                  scope={scope}
                  isActiveOnScope={isInspectedActiveOnScope}
                  settings={settings}
                  onUpdateSettings={updateSettings}
                  onApply={() => void onApplyInspected()}
                  applyPending={wallpaper.pending}
                  isFavorite={isInspectedFav}
                  inPlaylist={isInspectedInPlaylist}
                  onToggleFavorite={(item) =>
                    setSettings((current) => ({
                      ...current,
                      favorites: toggleSaved(current.favorites, item),
                    }))
                  }
                  onAddToPlaylist={(item) => {
                    if (settings.playlist.some((row) => row.path === item.path)) return;
                    setSettings((current) => ({
                      ...current,
                      playlist: [...current.playlist, item],
                    }));
                    toasts.push("success", t(settingsRef.current.language, "app.addedPlaylist"), item.title);
                  }}
                />
              </div>
            </div>
          ) : null}

          {page === "displays" ? (
            <DisplaySelector
              language={settings.language}
              monitors={daemon.monitors}
              wallpapers={daemon.wallpapers}
              selected={scope}
              onSelect={setScope}
              onPauseTarget={(target, paused) => void handlePauseTarget(target, paused)}
              onClearTarget={(target) => void handleClearTarget(target)}
              telemetry={daemon.telemetry}
              cpuHistory={daemon.cpuHistory}
              ramHistory={daemon.ramHistory}
              daemonRunning={daemon.running}
              pending={wallpaper.pending}
            />
          ) : null}

          {page === "playlist" ? (
            <PlaylistPanel
              settings={settings}
              current={inspectedSaved}
              activePath={activePath}
              countdownSeconds={countdownSeconds}
              onChange={setSettings}
              onPlay={(item) => void applySaved(item)}
              onNext={playNext}
              pending={wallpaper.pending}
            />
          ) : null}

          {page === "import" ? (
            <ImportLink
              language={settings.language}
              onImported={(next) => {
                setInspection(next);
                toasts.push("success", t(settings.language, "app.importedToast"), next.title);
              }}
              onApplyImported={(next) => {
                setInspection(next);
                void applyOne(savedFromInspection(next));
              }}
            />
          ) : null}

          {page === "settings" ? (
            <SettingsPanel
              settings={settings}
              onChange={setSettings}
              onNotify={(tone, title, detail) => toasts.push(tone, title, detail)}
              daemonRunning={daemon.running}
              daemonBusy={daemon.reconnecting}
              onRestartDaemon={handleRestartDaemon}
              onStopDaemon={handleStopDaemon}
            />
          ) : null}
        </main>

        <NowPlayingBar
          scope={scope}
          status={scopeStatus}
          settings={settings}
          pending={wallpaper.pending}
          onPause={() => void handlePauseTarget(scope, true)}
          onResume={() => void handlePauseTarget(scope, false)}
          onClear={() => void handleClearTarget(scope)}
          onNext={playNext}
          onToggleMute={handleToggleMute}
          onResetAllScope={() => setScope({ kind: "all" })}
          playlistCount={settings.playlist.length}
          playlistActive={settings.playlistEnabled && settings.playlist.length > 0}
          countdownSeconds={countdownSeconds}
        />
      </div>

      <DropOverlay language={settings.language} onDropPaths={(paths) => void handleDropPaths(paths)} />
      <ToastStack language={settings.language} toasts={toasts.toasts} onDismiss={toasts.dismiss} />
      <ShortcutsModal language={settings.language} open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}

export default App;
