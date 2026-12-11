import { convertFileSrc } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import type { ManagerSettings, SavedWallpaper } from "../settings";
import { t, type TranslationKey } from "../i18n";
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
  isActiveOnScope: boolean;
  settings: ManagerSettings;
  onUpdateSettings: (patch: Partial<ManagerSettings>) => void;
  onApply: () => void;
  applyPending: boolean;
  isFavorite: boolean;
  inPlaylist: boolean;
  onToggleFavorite: (item: SavedWallpaper) => void;
  onAddToPlaylist: (item: SavedWallpaper) => void;
}

const scaleOptions: { value: ScaleMode; labelKey: TranslationKey }[] = [
  { value: "fill", labelKey: "scale.fill" },
  { value: "fit", labelKey: "scale.fit" },
  { value: "stretch", labelKey: "scale.stretch" },
  { value: "center", labelKey: "scale.center" },
];

export function InspectorPanel({
  inspection,
  scope,
  isActiveOnScope,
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
  const [mediaFailed, setMediaFailed] = useState(false);

  useEffect(() => {
    setMediaFailed(false);
  }, [inspection?.path]);

  if (!inspection) {
    return (
      <aside
        aria-label={t(settings.language, "insp.aria")}
        className="glass-panel rounded-[var(--radius-lg)] border p-5"
      >
        <div className="flex aspect-video max-h-56 flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-border bg-surface-2/50 p-4 text-center">
          <p className="text-sm font-medium text-foreground">{t(settings.language, "insp.none")}</p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t(settings.language, "insp.noneHint")}
          </p>
        </div>
        <div className="mt-4 space-y-2 border-t border-border pt-4 text-xs text-muted-foreground">
          <div className="flex items-center justify-between">
            <span>{t(settings.language, "insp.targetDisplay")}</span>
            <span className="font-medium text-foreground">{targetLabel(scope, settings.language)}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>{t(settings.language, "insp.scaleMode")}</span>
            <span className="font-medium capitalize text-foreground">{settings.scale}</span>
          </div>
          <div className="flex items-center justify-between">
            <span>{t(settings.language, "insp.playbackSpeed")}</span>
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

  let assetUrl: string | null = null;
  if (!mediaFailed && (inspection.kind === "video" || (inspection.kind === "image" && !inspection.preview_data_url))) {
    try {
      assetUrl = convertFileSrc(inspection.path);
    } catch {
      assetUrl = null;
    }
  }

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
      aria-label={t(settings.language, "insp.aria2")}
      className="glass-panel overflow-hidden rounded-[var(--radius-lg)] border"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-surface-2/80">
        {inspection.preview_data_url ? (
          <img
            src={inspection.preview_data_url}
            alt={inspection.title}
            className="h-full w-full object-cover"
          />
        ) : inspection.kind === "video" && assetUrl && !mediaFailed ? (
          <video
            key={assetUrl}
            src={assetUrl}
            muted
            loop
            autoPlay
            playsInline
            onError={() => setMediaFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : inspection.kind === "image" && assetUrl && !mediaFailed ? (
          <img
            src={assetUrl}
            alt={inspection.title}
            onError={() => setMediaFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-muted-foreground">
            <IconKind kind={inspection.kind} size={28} />
            <span className="text-xs font-medium">{t(settings.language, "insp.previewUnavailable", { kind: kindLabel(inspection.kind, settings.language) })}</span>
          </div>
        )}

        {isActiveOnScope ? (
          <span className="glass-chrome absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-white/20 px-2.5 py-1 text-xs font-medium text-foreground">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
            {t(settings.language, "insp.activeOn", { target: targetLabel(scope, settings.language) })}
          </span>
        ) : null}
      </div>

      <div className="space-y-4 p-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <Badge tone={playable ? "accent" : "neutral"}>
              {kindLabel(inspection.kind, settings.language)}
            </Badge>
            <div className="flex items-center gap-1">
              {playable ? (
                <>
                  <button
                    type="button"
                    aria-label={isFavorite ? t(settings.language, "insp.removeFavorite") : t(settings.language, "insp.addFavorite")}
                    aria-pressed={isFavorite}
                    onClick={() => onToggleFavorite(savedItem)}
                    className={`flex size-8 items-center justify-center rounded-[var(--radius-sm)] border transition-colors ${
                      isFavorite
                        ? "border-warning/40 bg-warning-tint text-warning"
                        : "border-border bg-surface-1/70 text-muted-foreground hover:text-foreground"
                    }`}
                    title={isFavorite ? t(settings.language, "insp.favorited") : t(settings.language, "insp.favorite")}
                  >
                    <IconStar size={14} filled={isFavorite} />
                  </button>
                  <button
                    type="button"
                    aria-label={inPlaylist ? t(settings.language, "insp.inPlaylist") : t(settings.language, "insp.addToPlaylist")}
                    disabled={inPlaylist}
                    onClick={() => onAddToPlaylist(savedItem)}
                    className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface-1/70 text-muted-foreground hover:text-foreground disabled:opacity-50"
                    title={inPlaylist ? t(settings.language, "insp.inPlaylist") : t(settings.language, "insp.addToPlaylist")}
                  >
                    {inPlaylist ? <IconCheck size={14} /> : <IconPlus size={14} />}
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <h2 className="mt-2.5 break-words text-base font-semibold tracking-tight text-foreground">
            {inspection.title}
          </h2>
          {inspection.description ? (
            <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
              {inspection.description}
            </p>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 rounded-[var(--radius-sm)] border border-border bg-surface-2/60 px-2.5 py-1.5">
          <p className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground" title={inspection.path}>
            {inspection.path}
          </p>
          <button
            type="button"
            aria-label={t(settings.language, "insp.copyPath")}
            onClick={copyPath}
            className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-surface-3 hover:text-foreground"
            title={copied ? t(settings.language, "insp.copied") : t(settings.language, "insp.copyHint")}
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
              ? t(settings.language, "insp.selectPlayable")
              : applyPending
                ? t(settings.language, "insp.applying")
                : isActiveOnScope
                  ? t(settings.language, "insp.applyTuning")
                  : t(settings.language, "insp.applyTo", { target: targetLabel(scope, settings.language) })}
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
              {t(settings.language, "insp.tuning")}
            </span>
            {tuningOpen ? <IconChevronUp size={14} /> : <IconChevronDown size={14} />}
          </button>

          {tuningOpen ? (
            <div className="mt-3 space-y-3">
              <div>
                <p className="mb-1.5 text-xs font-medium text-muted-foreground">{t(settings.language, "insp.scaleMode")}</p>
                <SegmentedControl
                  ariaLabel={t(settings.language, "insp.scaleAria")}
                  options={scaleOptions.map((o) => ({ value: o.value, label: t(settings.language, o.labelKey) }))}
                  value={settings.scale}
                  onChange={(scale) => onUpdateSettings({ scale })}
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium text-muted-foreground">{t(settings.language, "insp.playbackSpeed")}</span>
                  <span className="tabular-nums font-mono text-foreground">{settings.rate}×</span>
                </div>
                <input
                  type="range"
                  aria-label={t(settings.language, "insp.speedAria")}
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
                    {t(settings.language, "insp.volume")}
                  </span>
                  <span className="tabular-nums font-mono text-foreground">
                    {settings.muted ? t(settings.language, "insp.muted") : `${Math.round(settings.volume * 100)}%`}
                  </span>
                </div>
                <input
                  type="range"
                  aria-label={t(settings.language, "insp.volumeAria")}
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
                label={t(settings.language, "insp.muteAudio")}
                checked={settings.muted}
                onChange={(muted) => onUpdateSettings({ muted })}
              />
              <Switch
                label={t(settings.language, "insp.audioReactive")}
                description={t(settings.language, "insp.audioReactiveHint")}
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
