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
  const activeTitle = status ? wallpaperDisplayTitle(status.id) : "No wallpaper assigned";

  return (
    <footer className="glass-chrome flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-2.5 lg:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {isFailed ? (
            <Badge tone="danger" dot>
              Failed
            </Badge>
          ) : isPaused ? (
            <Badge tone="warning" dot>
              Paused
            </Badge>
          ) : isPlaying ? (
            <Badge tone="success" dot>
              Playing
            </Badge>
          ) : (
            <Badge tone="neutral">Idle</Badge>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-medium text-foreground" title={status?.id}>
                {activeTitle}
              </p>
              <span className="hidden text-xs text-muted-foreground sm:inline">
                on {targetLabel(scope)}
              </span>
              {scope.kind !== "all" ? (
                <button
                  type="button"
                  onClick={onResetAllScope}
                  className="text-xs font-medium text-primary-ink hover:underline"
                >
                  Switch to All
                </button>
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
                Scale {settings.scale} · Rate {settings.rate}× ·{" "}
                {settings.muted ? "Muted" : `Vol ${Math.round(settings.volume * 100)}%`}
                {playlistActive && countdownSeconds !== null
                  ? ` · Next in ${formatClock(countdownSeconds)}`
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
          aria-label={settings.muted ? "Unmute playback default" : "Mute playback default"}
          title={settings.muted ? "Audio muted" : `Volume ${Math.round(settings.volume * 100)}%`}
        >
          <IconVolume size={15} muted={settings.muted} />
          <span className="hidden sm:inline">{settings.muted ? "Muted" : "Audio"}</span>
        </Button>

        {playlistCount > 0 ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={onNext}
            title="Play next in playlist (Ctrl/Cmd + Right)"
          >
            <IconSkipNext size={14} />
            <span>Next</span>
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
            <span>Resume</span>
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={pending || !status}
            onClick={onPause}
          >
            <IconPause size={14} />
            <span>Pause</span>
          </Button>
        )}

        <Button
          variant="destructive"
          size="sm"
          disabled={pending || !status}
          onClick={onClear}
        >
          <IconStop size={14} />
          <span>Clear</span>
        </Button>
      </div>
    </footer>
  );
}
