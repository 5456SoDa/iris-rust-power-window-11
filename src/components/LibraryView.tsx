import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  defaultLibraryPath,
  errorText,
  inspectPackage,
  libraryThumbnails,
  listLibrary,
} from "../api";
import type { LibraryViewMode } from "../settings";
import type { Inspection, LibraryEntry, WallpaperStatus } from "../types";
import { isPlayableKind, kindLabel, wallpaperDisplayTitle } from "../types";
import {
  IconCheck,
  IconClose,
  IconFolder,
  IconFolderUp,
  IconKind,
  IconLibrary,
  IconList,
  IconPlay,
  IconRefresh,
  IconSearch,
  IconSlideshow,
  IconStar,
} from "./ui/Icons";
import {
  Badge,
  Button,
  EmptyState,
  ErrorBanner,
  SegmentedControl,
} from "./ui/Primitives";

interface LibraryViewProps {
  selectedPath: string | null;
  initialPath: string;
  favoritePaths: string[];
  activeWallpapers: WallpaperStatus[];
  viewMode: LibraryViewMode;
  onChangeViewMode: (mode: LibraryViewMode) => void;
  onInspect: (inspection: Inspection) => void;
  onApplyEntry: (entry: LibraryEntry) => void;
  onToggleFavorite: (entry: LibraryEntry) => void;
  onStartSlideshow: (items: LibraryEntry[], everySeconds: number) => void;
  applyPending: boolean;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
}

type KindFilter = "all" | "package" | "scene" | "video" | "image" | "favorites";

const FILTER_ORDER: { value: KindFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "package", label: "Packages" },
  { value: "scene", label: "Scenes" },
  { value: "video", label: "Videos" },
  { value: "image", label: "Images" },
  { value: "favorites", label: "Favorites" },
];

export function LibraryView({
  selectedPath,
  initialPath,
  favoritePaths,
  activeWallpapers,
  viewMode,
  onChangeViewMode,
  onInspect,
  onApplyEntry,
  onToggleFavorite,
  onStartSlideshow,
  applyPending,
  searchInputRef,
}: LibraryViewProps) {
  const [folder, setFolder] = useState(initialPath);
  const [pathInput, setPathInput] = useState(initialPath);
  const [parentFolder, setParentFolder] = useState<string | null>(null);
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<KindFilter>("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [slideshowMode, setSlideshowMode] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [lastPickedPath, setLastPickedPath] = useState<string | null>(null);
  const [slideInterval, setSlideInterval] = useState("5");
  const [slideUnit, setSlideUnit] = useState<"seconds" | "minutes">("minutes");

  const favoriteSet = useMemo(() => new Set(favoritePaths), [favoritePaths]);
  const activePathSet = useMemo(() => {
    const paths = new Set<string>();
    for (const row of activeWallpapers) {
      paths.add(row.id.startsWith("local:") ? row.id.slice(6) : row.id);
    }
    return paths;
  }, [activeWallpapers]);

  const thumbsRef = useRef(thumbs);
  thumbsRef.current = thumbs;

  const openFolder = useCallback(async (targetPath: string) => {
    setLoading(true);
    setError(null);
    setPicked([]);
    setLastPickedPath(null);
    try {
      const resolvedPath = targetPath.trim() || (await defaultLibraryPath());
      const listing = await listLibrary(resolvedPath);
      setFolder(listing.path);
      setPathInput(listing.path);
      setParentFolder(listing.parent);
      setEntries(listing.entries);

      // Batch thumbnail loading for image assets (backend allows max 48 paths per call)
      const imagePaths = listing.entries
        .filter((entry) => entry.kind === "image")
        .map((entry) => entry.path);
      const nextThumbs: Record<string, string> = {};
      for (let i = 0; i < Math.min(imagePaths.length, 96); i += 48) {
        const chunk = imagePaths.slice(i, i + 48);
        if (chunk.length === 0) break;
        try {
          const loaded = await libraryThumbnails(chunk);
          for (const row of loaded) {
            if (row.preview_data_url) {
              nextThumbs[row.path] = row.preview_data_url;
            }
          }
        } catch {
          // Non-fatal thumbnail decode failures leave icon fallback cleanly.
        }
      }
      setThumbs(nextThumbs);

      // Concurrency-limited preview inspection for packages and scene folders (first 16)
      const richAssets = listing.entries
        .filter((entry) => entry.kind === "package" || entry.kind === "scene")
        .slice(0, 16);
      if (richAssets.length > 0) {
        let cursor = 0;
        const worker = async () => {
          while (cursor < richAssets.length) {
            const current = richAssets[cursor++];
            if (!current || thumbsRef.current[current.path]) continue;
            try {
              const info = await inspectPackage(current.path);
              if (info.preview_data_url) {
                setThumbs((prev) => ({
                  ...prev,
                  [current.path]: info.preview_data_url!,
                }));
              }
            } catch {
              // Skip unreadable packages silently.
            }
          }
        };
        void Promise.all([worker(), worker(), worker()]);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const startPath = initialPath.trim() || (await defaultLibraryPath());
        if (active) await openFolder(startPath);
      } catch (err) {
        if (active) {
          setError(errorText(err));
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [initialPath, openFolder]);

  const counts = useMemo(() => {
    const tally: Record<KindFilter, number> = {
      all: entries.length,
      package: 0,
      scene: 0,
      video: 0,
      image: 0,
      favorites: 0,
    };
    for (const entry of entries) {
      if (entry.kind === "package") tally.package += 1;
      else if (entry.kind === "scene") tally.scene += 1;
      else if (entry.kind === "video") tally.video += 1;
      else if (entry.kind === "image") tally.image += 1;
      if (favoriteSet.has(entry.path)) tally.favorites += 1;
    }
    return tally;
  }, [entries, favoriteSet]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter === "favorites" && !favoriteSet.has(entry.path)) return false;
      if (filter !== "all" && filter !== "favorites" && entry.kind !== filter) return false;
      if (query && !entry.name.toLowerCase().includes(query)) return false;
      return true;
    });
  }, [entries, filter, favoriteSet, search]);

  const images = useMemo(() => visible.filter((e) => e.kind === "image"), [visible]);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  const allImagesPicked = images.length > 0 && images.every((img) => pickedSet.has(img.path));

  async function selectEntry(entry: LibraryEntry) {
    if (entry.kind === "directory") {
      await openFolder(entry.path);
      return;
    }
    try {
      const details = await inspectPackage(entry.path);
      onInspect(details);
    } catch (err) {
      setError(errorText(err));
    }
  }

  function togglePicked(entry: LibraryEntry, shiftKey: boolean) {
    if (entry.kind !== "image") return;
    if (shiftKey && lastPickedPath) {
      const start = images.findIndex((i) => i.path === lastPickedPath);
      const end = images.findIndex((i) => i.path === entry.path);
      if (start !== -1 && end !== -1) {
        const [lo, hi] = start < end ? [start, end] : [end, start];
        const range = images.slice(lo, hi + 1).map((i) => i.path);
        setPicked((prev) => Array.from(new Set([...prev, ...range])));
        setLastPickedPath(entry.path);
        return;
      }
    }
    setPicked((prev) =>
      prev.includes(entry.path)
        ? prev.filter((p) => p !== entry.path)
        : [...prev, entry.path],
    );
    setLastPickedPath(entry.path);
  }

  function handleStartSlideshow() {
    const chosen = entries.filter((e) => e.kind === "image" && pickedSet.has(e.path));
    if (chosen.length === 0) return;
    const raw = Number(slideInterval);
    const val = Number.isFinite(raw) && raw > 0 ? raw : 1;
    const seconds = slideUnit === "minutes" ? Math.round(val * 60) : Math.round(val);
    onStartSlideshow(chosen, Math.max(5, seconds));
    setSlideshowMode(false);
    setPicked([]);
  }

  return (
    <div className="space-y-4">
      {/* Folder address & quick navigation */}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void openFolder(pathInput.trim());
        }}
        className="flex flex-wrap items-center gap-2 rounded-[var(--radius-lg)] border border-border bg-card p-2.5 shadow-(--shadow-card)"
      >
        <Button
          variant="ghost"
          size="sm"
          disabled={!parentFolder || loading}
          onClick={() => parentFolder && void openFolder(parentFolder)}
          title="Parent folder"
          aria-label="Go to parent folder"
        >
          <IconFolderUp size={15} />
          <span className="hidden sm:inline">Up</span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={loading}
          onClick={async () => {
            try {
              const def = await defaultLibraryPath();
              await openFolder(def);
            } catch (err) {
              setError(errorText(err));
            }
          }}
          title="Jump to default wallpaper folder"
        >
          Default
        </Button>
        <div className="relative min-w-[200px] flex-1">
          <input
            aria-label="Library folder path"
            value={pathInput}
            onChange={(event) => setPathInput(event.currentTarget.value)}
            placeholder="/path/to/wallpapers"
            spellCheck={false}
            className="h-8 w-full rounded-[var(--radius-sm)] border border-border bg-input px-3 font-mono text-xs text-foreground"
          />
        </div>
        <Button type="submit" variant="secondary" size="sm" disabled={loading}>
          Open
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={loading}
          aria-label="Reload folder"
          title="Reload current folder"
          onClick={() => void openFolder(folder)}
        >
          <IconRefresh size={14} className={loading ? "animate-spin" : ""} />
        </Button>
      </form>

      {/* Search & filter toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-56 sm:w-64">
            <IconSearch
              size={14}
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
            />
            <input
              ref={searchInputRef}
              type="search"
              aria-label="Filter folder contents"
              placeholder="Filter items... ( / )"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              className="h-8 w-full rounded-[var(--radius-md)] border border-border bg-card pr-7 pl-8 text-xs text-foreground placeholder:text-muted-foreground"
            />
            {search ? (
              <button
                type="button"
                aria-label="Clear search filter"
                onClick={() => setSearch("")}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
              >
                <IconClose size={12} />
              </button>
            ) : null}
          </div>

          <div role="tablist" aria-label="Filter by media type" className="flex flex-wrap gap-1">
            {FILTER_ORDER.map((tab) => {
              const active = filter === tab.value;
              const count = counts[tab.value];
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.value)}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-sm)] px-2.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-primary-tint text-primary"
                      : "text-muted-foreground hover:bg-surface-2 hover:text-foreground"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="tabular-nums text-[11px] opacity-75">{count}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {images.length > 0 ? (
            <Button
              variant={slideshowMode ? "primary" : "outline"}
              size="sm"
              onClick={() => {
                setSlideshowMode((prev) => !prev);
                setPicked([]);
              }}
            >
              <IconSlideshow size={14} />
              <span>{slideshowMode ? "Exit slideshow" : "Slideshow"}</span>
            </Button>
          ) : null}

          <SegmentedControl
            ariaLabel="Library layout"
            value={viewMode}
            onChange={onChangeViewMode}
            options={[
              { value: "grid", label: "Grid", icon: <IconLibrary size={13} /> },
              { value: "list", label: "List", icon: <IconList size={13} /> },
            ]}
          />
        </div>
      </div>

      {/* Multi-select Image Slideshow bar */}
      {slideshowMode ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-primary/30 bg-primary-tint px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-foreground">
              Image slideshow builder
            </p>
            <p className="text-xs text-muted-foreground">
              Click images to include. Hold Shift to select a continuous range.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setPicked(allImagesPicked ? [] : images.map((i) => i.path));
                setLastPickedPath(null);
              }}
            >
              {allImagesPicked ? "Deselect all" : `Select all (${images.length})`}
            </Button>
            <div className="flex items-center gap-1">
              <input
                aria-label="Slideshow interval value"
                inputMode="numeric"
                value={slideInterval}
                onChange={(event) => setSlideInterval(event.currentTarget.value)}
                className="h-8 w-16 rounded-[var(--radius-sm)] border border-border bg-card px-2 text-center tabular-nums text-xs text-foreground"
              />
              <select
                aria-label="Slideshow interval unit"
                value={slideUnit}
                onChange={(event) =>
                  setSlideUnit(event.currentTarget.value === "seconds" ? "seconds" : "minutes")
                }
                className="h-8 rounded-[var(--radius-sm)] border border-border bg-card px-2 text-xs text-foreground"
              >
                <option value="seconds">sec</option>
                <option value="minutes">min</option>
              </select>
            </div>
            <Button
              variant="primary"
              size="sm"
              disabled={picked.length === 0 || applyPending}
              onClick={handleStartSlideshow}
            >
              <IconPlay size={13} />
              <span>
                {picked.length === 0 ? "Select images" : `Rotate ${picked.length} images`}
              </span>
            </Button>
          </div>
        </div>
      ) : null}

      {error ? (
        <ErrorBanner
          title="Could not open folder"
          message={error}
          action={
            <Button size="sm" variant="secondary" onClick={() => void openFolder(folder)}>
              Retry
            </Button>
          }
        />
      ) : null}

      {/* Main Content Region */}
      {loading ? (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-card"
            >
              <div className="aspect-video animate-pulse bg-surface-2" />
              <div className="space-y-2 p-3">
                <div className="h-4 w-2/3 animate-pulse rounded bg-surface-2" />
                <div className="h-3 w-1/3 animate-pulse rounded bg-surface-2" />
              </div>
            </div>
          ))}
        </div>
      ) : error && entries.length === 0 ? null : visible.length === 0 ? (
        <EmptyState
          icon={<IconFolder size={20} />}
          title={
            entries.length === 0
              ? "This folder is empty"
              : "No matching wallpapers"
          }
          description={
            entries.length === 0
              ? "Drop packages, scene directories, videos, or images into this window, or navigate to a folder containing wallpapers."
              : "Try clearing the search query or switching to a broader media filter."
          }
          action={
            entries.length > 0 ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setFilter("all");
                }}
              >
                Reset filters
              </Button>
            ) : undefined
          }
        />
      ) : viewMode === "grid" ? (
        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((entry) => {
            const thumb = thumbs[entry.path];
            const isSelected = entry.path === selectedPath;
            const isActive = activePathSet.has(entry.path);
            const isFav = favoriteSet.has(entry.path);
            const isPicked = pickedSet.has(entry.path);
            const playable = isPlayableKind(entry.kind);

            return (
              <div
                key={entry.path}
                className={`group flex flex-col overflow-hidden rounded-[var(--radius-lg)] border bg-card transition-[border-color,box-shadow] duration-150 ${
                  isSelected
                    ? "border-primary ring-1 ring-primary shadow-sm"
                    : "border-border shadow-(--shadow-card) hover:border-border-strong"
                }`}
              >
                <button
                  type="button"
                  onClick={(event) => {
                    if (slideshowMode && entry.kind === "image") {
                      togglePicked(entry, event.shiftKey);
                      return;
                    }
                    void selectEntry(entry);
                  }}
                  onDoubleClick={() => {
                    if (!slideshowMode && playable) onApplyEntry(entry);
                  }}
                  className="relative aspect-video w-full overflow-hidden bg-surface-2 text-left"
                >
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={entry.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
                      <IconKind kind={entry.kind} size={24} />
                      <span className="text-[11px] font-medium">{kindLabel(entry.kind)}</span>
                    </div>
                  )}

                  {isActive ? (
                    <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-400" />
                      Active
                    </span>
                  ) : null}

                  {slideshowMode && entry.kind === "image" ? (
                    <span
                      className={`absolute top-2 right-2 flex size-6 items-center justify-center rounded-[var(--radius-sm)] border ${
                        isPicked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-white/50 bg-black/50 text-white"
                      }`}
                    >
                      {isPicked ? <IconCheck size={14} /> : null}
                    </span>
                  ) : null}
                </button>

                <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => void selectEntry(entry)}
                      className="block w-full truncate text-left text-sm font-medium text-foreground hover:text-primary"
                      title={entry.name}
                    >
                      {wallpaperDisplayTitle(entry.name)}
                    </button>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {kindLabel(entry.kind)}
                    </p>
                  </div>

                  {playable ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={isFav ? `Unfavorite ${entry.name}` : `Favorite ${entry.name}`}
                        aria-pressed={isFav}
                        onClick={() => onToggleFavorite(entry)}
                        className={`flex size-7 items-center justify-center rounded-[var(--radius-sm)] transition-colors ${
                          isFav
                            ? "text-warning"
                            : "text-muted-foreground opacity-60 hover:bg-surface-2 hover:text-foreground hover:opacity-100"
                        }`}
                      >
                        <IconStar size={14} filled={isFav} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Apply ${entry.name}`}
                        disabled={applyPending}
                        onClick={() => onApplyEntry(entry)}
                        title="Apply immediately"
                        className="flex size-7 items-center justify-center rounded-[var(--radius-sm)] bg-surface-2 text-foreground transition-colors hover:bg-primary hover:text-primary-foreground disabled:opacity-45"
                      >
                        <IconPlay size={12} />
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Compact tabular list mode */
        <div className="overflow-x-auto rounded-[var(--radius-lg)] border border-border bg-card shadow-(--shadow-card)">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-2/60 text-xs font-medium text-muted-foreground">
                <th className="px-4 py-2.5">Name</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.map((entry) => {
                const isSelected = entry.path === selectedPath;
                const isActive = activePathSet.has(entry.path);
                const isFav = favoriteSet.has(entry.path);
                const playable = isPlayableKind(entry.kind);

                return (
                  <tr
                    key={entry.path}
                    className={`transition-colors ${
                      isSelected ? "bg-primary-tint/50" : "hover:bg-surface-2/50"
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={(event) => {
                          if (slideshowMode && entry.kind === "image") {
                            togglePicked(entry, event.shiftKey);
                            return;
                          }
                          void selectEntry(entry);
                        }}
                        className="flex items-center gap-2.5 text-left font-medium text-foreground hover:text-primary"
                      >
                        <IconKind kind={entry.kind} size={16} />
                        <span className="truncate max-w-[320px]">{entry.name}</span>
                      </button>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-muted-foreground">
                      {kindLabel(entry.kind)}
                    </td>
                    <td className="px-3 py-2.5">
                      {isActive ? (
                        <Badge tone="success" dot>
                          Active
                        </Badge>
                      ) : slideshowMode && pickedSet.has(entry.path) ? (
                        <Badge tone="accent">Selected</Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {playable ? "Ready" : "Folder"}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {playable ? (
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={isFav ? `Unfavorite ${entry.name}` : `Favorite ${entry.name}`}
                            onClick={() => onToggleFavorite(entry)}
                          >
                            <IconStar size={14} filled={isFav} />
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={applyPending}
                            onClick={() => onApplyEntry(entry)}
                          >
                            Apply
                          </Button>
                        </div>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void selectEntry(entry)}
                        >
                          Open
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
