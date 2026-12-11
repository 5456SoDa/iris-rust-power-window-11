import type { ManagerSettings } from "../settings";
import type { MonitorTarget, WallpaperStatus } from "../types";
import { targetLabel, wallpaperDisplayTitle } from "../types";
import {
  IconPause,
  IconPlay,
  IconSkipNext,
  IconStop,
  IconVolume,
} from "./ui/Icons";
import { Badge, Button } from "./ui/Primitives";
import { t } from "../i18n";

interface NowPlayingBarProps {
  scope: MonitorTarget;
  status: WallpaperStatus | undefined;
  settings: ManagerSettings;
  pending: boolean;
  onPause: () => void;
  onResume: () => void;
  onClear: () => void;
  onNext: () => void;
  onToggleMute: () => void;
  onResetAllScope: () => void;
  playlistCount: number;
  playlistActive: boolean;
  countdownSeconds: number | null;
}

function formatClock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function NowPlayingBar({
  scope,
  status,
  settings,
  pending,
  onPause,
  onResume,
  onClear,
  onNext,
  onToggleMute,
  onResetAllScope,
  playlistCount,
  playlistActive,
  countdownSeconds,
}: NowPlayingBarProps) {
  const isPaused = status?.state === "paused";
  const isFailed = status?.state === "failed";
  const isPlaying = status?.state === "playing";
  const activeTitle = status ? wallpaperDisplayTitle(status.id) : t(settings.language, "now.noWallpaper");

  return (
    <footer className="glass-chrome flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-2.5 lg:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {isFailed ? (
            <Badge tone="danger" dot>{t(settings.language, "now.failed")}</Badge>
          ) : isPaused ? (
            <Badge tone="warning" dot>{t(settings.language, "now.paused")}</Badge>
          ) : isPlaying ? (
            <Badge tone="success" dot>{t(settings.language, "now.playing")}</Badge>
          ) : (
            <Badge tone="neutral">{t(settings.language, "now.idle")}</Badge>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-medium text-foreground" title={status?.id}>
                {activeTitle}
              </p>
              <span className="hidden text-xs text-muted-foreground sm:inline">{t(settings.language, "now.on")} {targetLabel(scope, settings.language)} </span>
              {scope.kind !== "all" ? (
                <button
                  type="button"
                  onClick={onResetAllScope}
                  className="text-xs font-medium text-primary-ink hover:underline"
                >{t(settings.language, "now.switchAll")}</button>
              ) : null}
            </div>
            {status?.message ? (
              <p
                className={`truncate text-xs ${
                  isFailed ? "text-destructive" : "text-muted-foreground"
                }`}
              >
                {status.message}
              </p>
            ) : (
              <p className="hidden truncate tabular-nums text-xs text-muted-foreground sm:block">
                {t(settings.language, "now.scale")} {settings.scale} · {t(settings.language, "now.rate")} {settings.rate}× ·{" "}{settings.muted ? t(settings.language, "now.muted") : `t(settings.language, "now.vol") ${Math.round(settings.volume * 100)}%`}
                {playlistActive && countdownSeconds !== null
                  ? ` · ${t(settings.language, "now.nextIn")} ${formatClock(countdownSeconds)}`
                  : ""}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          variant="ghost"
          size="sm"
          onClick={onToggleMute}
          aria-label={settings.muted ? t(settings.language, "now.unmuteDefault") : t(settings.language, "now.muteDefault")}
          title={settings.muted ? t(settings.language, "now.audioMuted") : t(settings.language, "now.volumePct", { pct: Math.round(settings.volume * 100) })}
        >
          <IconVolume size={15} muted={settings.muted} />
          <span className="hidden sm:inline">{settings.muted ? t(settings.language, "now.muted") : t(settings.language, "now.audio")}</span>
        </Button>

        {playlistCount > 0 ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={onNext}
            title={t(settings.language, "now.nextTitle")}
          >
            <IconSkipNext size={14} />
            <span>{t(settings.language, "now.next")}</span>
          </Button>
        ) : null}

        {isPaused ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={onResume}
          >
            <IconPlay size={14} />
            <span>{t(settings.language, "now.resume")}</span>
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending || !status}
            onClick={onPause}
          >
            <IconPause size={14} />
            <span>{t(settings.language, "now.pause")}</span>
          </Button>
        )}

        <Button
          variant="destructive"
          size="sm"
          disabled={pending || !status}
          onClick={onClear}
        >
          <IconStop size={14} />
          <span>{t(settings.language, "now.clear")}</span>
        </Button>
      </div>
    </footer>
  );
}
