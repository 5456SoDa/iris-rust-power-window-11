import type { ScaleMode } from "./types";
import type { Language } from "./i18n";

export type { Language };

export type ThemeMode = "light" | "dark" | "system";
export type LibraryViewMode = "grid" | "list";

export interface SavedWallpaper {
  path: string;
  kind: string;
  title: string;
}

export interface ManagerSettings {
  language: Language;
  theme: ThemeMode;
  /** Hex accent colour. Empty means the built-in Iris violet. */
  accentColor: string;
  libraryPath: string;
  scale: ScaleMode;
  volume: number;
  muted: boolean;
  looping: boolean;
  rate: number;
  fpsCap: string;
  batteryFps: string;
  /** 0.5–1.0 render fraction. The window covers the output. */
  renderScale: number;
  /** On battery keep the last frame instead of lowering the frame rate. */
  batteryStatic: boolean;
  gpuPreference: "auto" | "discrete" | "integrated";
  pauseOnFullscreen: boolean;
  pauseOnGame: boolean;
  audioReactive: boolean;
  favorites: SavedWallpaper[];
  recent: SavedWallpaper[];
  playlist: SavedWallpaper[];
  playlistEnabled: boolean;
  playlistMinutes: number;
  playlistSeconds: number;
  shufflePlaylist: boolean;
  sidebarCollapsed: boolean;
  libraryViewMode: LibraryViewMode;
}

/** Ready-made accent colours for the appearance section. */
export const ACCENT_PRESETS: { label: string; value: string }[] = [
  { label: "Iris", value: "" },
  { label: "Violet", value: "#7c3aed" },
  { label: "Ocean", value: "#2563eb" },
  { label: "Teal", value: "#0d9488" },
  { label: "Forest", value: "#15803d" },
  { label: "Amber", value: "#b45309" },
  { label: "Rose", value: "#e11d48" },
  { label: "Slate", value: "#475569" },
];

export function isHexColour(value: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(value);
}

function hexParts(hex: string): [number, number, number] | null {
  if (!isHexColour(hex)) return null;
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function toHex(parts: number[]): string {
  const body = parts
    .map((value) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0"))
    .join("");
  return `#${body}`;
}

function channelLuminance(value: number): number {
  const channel = value / 255;
  return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const parts = hexParts(hex);
  if (!parts) return 0;
  const [r, g, b] = parts;
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const high = Math.max(first, second);
  const low = Math.min(first, second);
  return (high + 0.05) / (low + 0.05);
}

export function mixColour(from: string, to: string, weight: number): string {
  const a = hexParts(from);
  const b = hexParts(to);
  if (!a || !b) return from;
  return toHex(a.map((channel, index) => channel + (b[index]! - channel) * weight));
}

/**
 * The same accent, moved towards black or white until it reads as text on
 * `background`. A dark pick such as Slate or Forest stays readable this way.
 */
export function readableAccent(accent: string, background: string, minimum = 4.5): string {
  if (!hexParts(accent)) return accent;
  if (contrastRatio(accent, background) >= minimum) return accent;
  const towards = relativeLuminance(background) > 0.5 ? "#000000" : "#ffffff";
  for (let step = 1; step <= 20; step += 1) {
    const candidate = mixColour(accent, towards, step / 20);
    if (contrastRatio(candidate, background) >= minimum) return candidate;
  }
  return towards;
}

/** White or near-black, whichever reads better on a solid accent fill. */
export function onAccent(accent: string): string {
  return contrastRatio("#ffffff", accent) >= contrastRatio("#0b0d12", accent)
    ? "#ffffff"
    : "#0b0d12";
}

const KEY = "iris.settings.v1";

export const defaultSettings: ManagerSettings = {
  language: "en",
  theme: "system",
  accentColor: "",
  libraryPath: "",
  scale: "fill",
  volume: 1,
  muted: false,
  looping: true,
  rate: 1,
  fpsCap: "",
  batteryFps: "15",
  renderScale: 1,
  batteryStatic: false,
  gpuPreference: "auto",
  pauseOnFullscreen: true,
  pauseOnGame: true,
  audioReactive: false,
  favorites: [],
  recent: [],
  playlist: [],
  playlistEnabled: false,
  playlistMinutes: 30,
  playlistSeconds: 1800,
  shufflePlaylist: false,
  sidebarCollapsed: false,
  libraryViewMode: "grid",
};

export function rememberWallpaper(
  list: SavedWallpaper[],
  item: SavedWallpaper,
  limit: number,
): SavedWallpaper[] {
  const next = [item, ...list.filter((entry) => entry.path !== item.path)];
  return next.slice(0, limit);
}

export function toggleSaved(list: SavedWallpaper[], item: SavedWallpaper): SavedWallpaper[] {
  if (list.some((entry) => entry.path === item.path)) {
    return list.filter((entry) => entry.path !== item.path);
  }
  return [...list, item];
}

export function nextPlaylistIndex(length: number, current: number, shuffle: boolean): number {
  if (length <= 1) return 0;
  if (!shuffle) return (current + 1) % length;
  let pick = current;
  while (pick === current) {
    pick = Math.floor(Math.random() * length);
  }
  return pick;
}

export function loadSettings(): ManagerSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultSettings;
    const parsed = JSON.parse(raw) as Partial<ManagerSettings>;
    const next: ManagerSettings = { ...defaultSettings, ...parsed };
    next.favorites = Array.isArray(parsed.favorites) ? parsed.favorites : [];
    next.recent = Array.isArray(parsed.recent) ? parsed.recent : [];
    next.playlist = Array.isArray(parsed.playlist) ? parsed.playlist : [];
    if (!Number.isFinite(next.playlistMinutes) || next.playlistMinutes < 1) {
      next.playlistMinutes = defaultSettings.playlistMinutes;
    }
    if (!Number.isFinite(next.playlistSeconds) || next.playlistSeconds < 5) {
      next.playlistSeconds = next.playlistMinutes * 60;
    }
    if (next.language !== "en" && next.language !== "th") {
      next.language = "en";
    }
    if (next.libraryViewMode !== "grid" && next.libraryViewMode !== "list") {
      next.libraryViewMode = "grid";
    }
    if (!Number.isFinite(next.rate) || next.rate <= 0 || next.rate > 8) {
      next.rate = 1;
    }
    if (!Number.isFinite(next.volume) || next.volume < 0 || next.volume > 1) {
      next.volume = 1;
    }
    if (!Number.isFinite(next.renderScale) || next.renderScale < 0.5 || next.renderScale > 1) {
      next.renderScale = 1;
    }
    if (typeof next.batteryStatic !== "boolean") {
      next.batteryStatic = false;
    }
    if (
      next.gpuPreference !== "auto" &&
      next.gpuPreference !== "discrete" &&
      next.gpuPreference !== "integrated"
    ) {
      next.gpuPreference = "auto";
    }
    if (typeof next.accentColor !== "string" || (next.accentColor && !isHexColour(next.accentColor))) {
      next.accentColor = "";
    }
    return next;
  } catch {
    return defaultSettings;
  }
}

export function saveSettings(settings: ManagerSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota failures in restricted preview contexts.
  }
}
