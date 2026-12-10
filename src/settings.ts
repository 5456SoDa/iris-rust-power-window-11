import type { ScaleMode } from "./types";

export type ThemeMode = "light" | "dark" | "system";
export type LibraryViewMode = "grid" | "list";

export interface SavedWallpaper {
  path: string;
  kind: string;
  title: string;
}

export interface ManagerSettings {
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

const KEY = "iris.settings.v1";

export const defaultSettings: ManagerSettings = {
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
    if (next.libraryViewMode !== "grid" && next.libraryViewMode !== "list") {
      next.libraryViewMode = "grid";
    }
    if (!Number.isFinite(next.rate) || next.rate <= 0 || next.rate > 8) {
      next.rate = 1;
    }
    if (!Number.isFinite(next.volume) || next.volume < 0 || next.volume > 1) {
      next.volume = 1;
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
