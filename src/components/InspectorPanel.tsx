import { useState } from "react";
import type { ManagerSettings, SavedWallpaper } from "../settings";
import type { Inspection, MonitorTarget, ScaleMode } from "../types";
import { isPlayableKind, kindLabel, targetLabel } from "../types";
import {
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconCopy,
  IconKind,
  IconPlay,
  IconPlus,
  IconSliders,
  IconStar,
  IconVolume,
} from "./ui/Icons";
import { Badge, Button, SegmentedControl, Switch } from "./ui/Primitives";

interface InspectorPanelProps {
  inspection: Inspection | null;
  scope: MonitorTarget;
  settings: ManagerSettings;
  onUpdateSettings: (patch: Partial<ManagerSettings>) => void;
  onApply: () => void;
  applyPending: boolean;
  isFavorite: boolean;
  inPlaylist: boolean;
  onToggleFavorite: (item: SavedWallpaper) => void;
  onAddToPlaylist: (item: SavedWallpaper) => void;
}

const scaleOptions: { value: ScaleMode; label: string }[] = [
  { value: "fill", label: "Fill" },
  { value: "fit", label: "Fit" },
  { value: "stretch", label: "Stretch" },
  { value: "center", label: "Center" },
];

export function InspectorPanel({
  inspection,
  scope,
  settings,
  onUpdateSettings,
  onApply,
  applyPending,
  isFavorite,
  inPlaylist,
  onToggleFavorite,
  onAddToPlaylist,
}: InspectorPanelProps) {
  const [copied, setCopied] = useState(false);
  const [tuningOpen, setTuningOpen] = useState(true);

  if (!inspection) {
    return (
      <aside
        aria-label="Wallpaper inspector"
        className="rounded-[var(--radius-lg)] border border-border bg-card p-5 shadow-(--shadow-card)"
      >
        <div className="flex aspect-video flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-border bg-surface-2/60 p-4 text-center">
          <p className="text-sm font-medium text-foreground">No wallpaper selected</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Click any item in the library or drop a file anywhere in Iris to preview details and
            playback options.
          </p>
        </div>
        <div className="mt-4 space-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
          <div className="flex items-center justify-between">
            <span>Target display</span>
            <span className="font-medium text-foreground">{targetLabel(scope)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Scale mode</span>
            <span className="font-medium capitalize text-foreground">{settings.scale}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>Playback speed</span>
            <span className="tabular-nums font-medium text-foreground">{settings.rate}×</span>
          </div>
        </div>
      </aside>
    );
  }

  const playable = isPlayableKind(inspection.kind);
  const savedItem: SavedWallpaper = {
    path: inspection.path,
    kind: inspection.kind,
    title: inspection.title || inspection.path,
  };

  function copyPath() {
    if (!inspection) return;
    void navigator.clipboard
      ?.writeText(inspection.path)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      })
      .catch(() => {});
  }

  return (
    <aside
      aria-label="Wallpaper inspector"
      className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-card shadow-(--shadow-card)"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-surface-2">
        {inspection.preview_data_url ? (
          <img
            src={inspection.preview_data_url}
            alt={inspection.title}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <IconKind kind={inspection.kind} size={28} />
            <span className="text-xs font-medium">{kindLabel(inspection.kind)} preview unavailable</span>
          </div>
        )}
      </div>

      <div className="space-y-4 p-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <Badge tone={playable ? "accent" : "neutral"}>
              {kindLabel(inspection.kind)}
            </Badge>
            <div className="flex items-center gap-1">
              {playable ? (
                <>
                  <button
                    type="button"
                    aria-label={isFavorite ? "Remove from favorites" : "Add to favorites"}
                    aria-pressed={isFavorite}
                    onClick={() => onToggleFavorite(savedItem)}
                    className={`flex size-8 items-center justify-center rounded-[var(--radius-sm)] border transition-colors ${
                      isFavorite
                        ? "border-warning/40 bg-warning-tint text-warning"
                        : "border-border bg-surface-1 text-muted-foreground hover:text-foreground"
                    }`}
                    title={isFavorite ? "Favorited" : "Favorite"}
                  >
                    <IconStar size={14} filled={isFavorite} />
                  </button>
                  <button
                    type="button"
                    aria-label={inPlaylist ? "Already in playlist" : "Add to playlist"}
                    disabled={inPlaylist}
                    onClick={() => onAddToPlaylist(savedItem)}
                    className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface-1 text-muted-foreground hover:text-foreground disabled:opacity-50"
                    title={inPlaylist ? "In playlist" : "Add to playlist"}
                  >
                    {inPlaylist ? <IconCheck size={14} /> : <IconPlus size={14} />}
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <h2 className="mt-2.5 text-base font-semibold tracking-tight text-foreground break-words">
            {inspection.title}
          </h2>
          {inspection.description ? (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground line-clamp-3">
              {inspection.description}
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-surface-2/60 px-2.5 py-1.5">
          <p className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground" title={inspection.path}>
            {inspection.path}
          </p>
          <button
            type="button"
            aria-label="Copy file path"
            onClick={copyPath}
            className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-3 hover:text-foreground"
            title={copied ? "Copied" : "Copy path"}
          >
            {copied ? <IconCheck size={13} className="text-success" /> : <IconCopy size={13} />}
          </button>
        </div>

        <Button
          variant="primary"
          size="md"
          className="w-full"
          disabled={!playable || applyPending}
          onClick={onApply}
        >
          <IconPlay size={14} />
          <span>
            {!playable
              ? "Select a playable file"
              : applyPending
                ? "Applying..."
                : `Apply to ${targetLabel(scope)}`}
          </span>
        </Button>

        <div className="border-t border-border pt-3">
          <button
            type="button"
            aria-expanded={tuningOpen}
            onClick={() => setTuningOpen((open) => !open)}
            className="flex w-full items-center justify-between py-1 text-xs font-semibold text-foreground"
          >
            <span className="flex items-center gap-1.5">
              <IconSliders size={14} className="text-muted-foreground" />
              Playback tuning
            </span>
            {tuningOpen ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          </button>

          {tuningOpen ? (
            <div className="mt-3 space-y-3">
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">Scale mode</p>
                <SegmentedControl
                  ariaLabel="Scale mode"
                  options={scaleOptions}
                  value={settings.scale}
                  onChange={(scale) => onUpdateSettings({ scale })}
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium text-muted-foreground">Playback speed</span>
                  <span className="tabular-nums font-mono text-foreground">{settings.rate}×</span>
                </div>
                <input
                  type="range"
                  aria-label="Playback speed"
                  min={0.25}
                  max={2}
                  step={0.25}
                  value={Math.min(2, Math.max(0.25, settings.rate))}
                  onChange={(event) =>
                    onUpdateSettings({ rate: Number(event.currentTarget.value) })
                  }
                  className="w-full accent-primary"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="flex items-center gap-1.5 font-medium text-muted-foreground">
                    <IconVolume size={13} muted={settings.muted} />
                    Volume
                  </span>
                  <span className="tabular-nums font-mono text-foreground">
                    {settings.muted ? "Muted" : `${Math.round(settings.volume * 100)}%`}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Audio volume"
                  min={0}
                  max={1}
                  step={0.05}
                  disabled={settings.muted}
                  value={settings.volume}
                  onChange={(event) =>
                    onUpdateSettings({ volume: Number(event.currentTarget.value) })
                  }
                  className="w-full accent-primary disabled:opacity-40"
                />
              </div>

              <Switch
                label="Mute audio"
                checked={settings.muted}
                onChange={(muted) => onUpdateSettings({ muted })}
              />
              <Switch
                label="Audio reactive FFT"
                description="Feed live system audio spectrum to supported scenes"
                checked={settings.audioReactive}
                onChange={(audioReactive) => onUpdateSettings({ audioReactive })}
              />
            </div>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
