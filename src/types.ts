export type MonitorTarget =
  | { kind: "all" }
  | { kind: "primary" }
  | { kind: "index"; index: number }
  | { kind: "connector"; name: string };

export type WallpaperSource =
  | { kind: "package"; path: string }
  | { kind: "video"; path: string }
  | { kind: "image"; path: string }
  | { kind: "scene_directory"; path: string };

export type ScaleMode = "fill" | "fit" | "stretch" | "center";

export type RunState = "playing" | "paused" | "failed";

export interface MonitorInfo {
  index: number;
  connector: string;
  name: string;
  width_px: number;
  height_px: number;
  scale: number;
  primary: boolean;
  refresh_millihz: number | null;
}

export interface WallpaperStatus {
  id: string;
  target: MonitorTarget;
  state: RunState;
  message: string | null;
}

export interface WallpaperConfig {
  id: string;
  source: WallpaperSource;
  target: MonitorTarget;
  playback: {
    rate: number;
    looping: boolean;
    muted: boolean;
  };
  audio_reactive: boolean;
  volume: number;
  fps_cap: number | null;
  scale: ScaleMode;
  pause_on_fullscreen: boolean;
  pause_on_game: boolean;
  battery_fps?: number | null;
  render_scale?: number;
  battery_static?: boolean;
  gpu_preference?: "auto" | "discrete" | "integrated";
}

export interface PlaylistStatus {
  enabled: boolean;
  count: number;
  current_index: number | null;
  current_id: string | null;
  next_in_secs: number | null;
  interval_secs: number;
}

export interface ImportedMedia {
  path: string;
  kind: string;
  bytes: number;
}

export interface DaemonStatus {
  running: boolean;
  wallpapers: WallpaperStatus[];
}

export interface TelemetryReport {
  cpu: number;
  cores: number[];
  ram_used: number;
  ram_total: number;
  ram_fraction: number;
  net_rx: number;
  net_tx: number;
  battery: number;
  on_battery: boolean;
  charging: boolean;
  fullscreen: boolean;
}

export interface Inspection {
  path: string;
  kind: string;
  title: string;
  description: string;
  preview_data_url: string | null;
}

export interface LibraryEntry {
  path: string;
  name: string;
  kind: string;
}

export interface LibraryListing {
  path: string;
  parent: string | null;
  entries: LibraryEntry[];
}

export interface ExtensionStatus {
  gnome: boolean;
  installed: boolean;
  installed_version: number | null;
  bundled_version: number;
  state: string;
  state_code: number | null;
  needs_relogin: boolean;
  detail: string | null;
  path: string;
}

export type PageId = "library" | "displays" | "playlist" | "import" | "settings";

export function targetLabel(target: MonitorTarget, lang: Language = "en"): string {
  switch (target.kind) {
    case "all":
      return translate(lang, "target.all");
    case "primary":
      return translate(lang, "target.primary");
    case "index":
      return translate(lang, "target.display", { index: target.index });
    case "connector":
      return target.name;
  }
}

export function targetKey(target: MonitorTarget): string {
  switch (target.kind) {
    case "all":
      return "all";
    case "primary":
      return "primary";
    case "index":
      return `index:${target.index}`;
    case "connector":
      return `connector:${target.name}`;
  }
}

export function targetsEqual(a: MonitorTarget, b: MonitorTarget): boolean {
  return targetKey(a) === targetKey(b);
}

export function sourceFor(kind: string, path: string): WallpaperSource | null {
  if (kind === "package") return { kind: "package", path };
  if (kind === "scene" || kind === "scene_directory") return { kind: "scene_directory", path };
  if (kind === "image") return { kind: "image", path };
  if (kind === "video") return { kind: "video", path };
  return null;
}

export function isPlayableKind(kind: string): boolean {
  return sourceFor(kind, "") !== null;
}

import { t as translate, type Language, type TranslationKey } from "./i18n";

/** Kind label in the UI language. Defaults to English for non-UI callers. */
export function kindLabel(kind: string, lang: Language = "en"): string {
  const key: TranslationKey | null =
    kind === "package" ? "kind.package"
    : kind === "scene" || kind === "scene_directory" ? "kind.scene"
    : kind === "video" ? "kind.video"
    : kind === "image" ? "kind.image"
    : kind === "directory" ? "kind.directory"
    : null;
  return key ? translate(lang, key) : kind;
}

export function wallpaperFor(
  connector: string,
  wallpapers: WallpaperStatus[],
): WallpaperStatus | undefined {
  return (
    wallpapers.find(
      (row) => row.target.kind === "connector" && row.target.name === connector,
    ) ?? wallpapers.find((row) => row.target.kind === "all")
  );
}

export function wallpaperForTarget(
  target: MonitorTarget,
  wallpapers: WallpaperStatus[],
): WallpaperStatus | undefined {
  if (target.kind === "all") {
    // The daemon reports one row per output, so prefer a row that is doing
    // something before falling back to the first output.
    return (
      wallpapers.find((row) => row.target.kind === "all") ??
      wallpapers.find((row) => row.state === "playing") ??
      wallpapers.find((row) => row.state === "paused") ??
      wallpapers.find((row) => row.state === "failed") ??
      wallpapers[0]
    );
  }
  if (target.kind === "connector") {
    return wallpaperFor(target.name, wallpapers);
  }
  return wallpapers.find((row) => targetsEqual(row.target, target));
}

export function wallpaperDisplayTitle(id: string): string {
  const clean = id.startsWith("local:") ? id.slice(6) : id;
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? clean;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const decimals = unit >= 2 ? 1 : 0;
  return `${value.toFixed(decimals)} ${units[unit]}`;
}

export function formatRefreshHz(millihz: number | null): string | null {
  if (millihz == null || millihz <= 0) return null;
  return `${Math.round(millihz / 1000)} Hz`;
}
