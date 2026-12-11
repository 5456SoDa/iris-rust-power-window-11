import type {
  MonitorInfo,
  MonitorTarget,
  TelemetryReport,
  WallpaperStatus,
} from "../types";
import {
  formatBytes,
  formatRefreshHz,
  wallpaperDisplayTitle,
  wallpaperFor,
} from "../types";
import {
  IconCpu,
  IconDisplay,
  IconPause,
  IconPlay,
  IconStop,
} from "./ui/Icons";
import { Badge, Button, EmptyState } from "./ui/Primitives";

interface DisplaySelectorProps {
  monitors: MonitorInfo[];
  wallpapers: WallpaperStatus[];
  selected: MonitorTarget;
  onSelect: (target: MonitorTarget) => void;
  onPauseTarget: (target: MonitorTarget, paused: boolean) => void;
  onClearTarget: (target: MonitorTarget) => void;
  telemetry: TelemetryReport | null;
  cpuHistory: number[];
  ramHistory: number[];
  daemonRunning: boolean;
  pending: boolean;
}

function Sparkline({
  samples,
  id,
}: {
  samples: number[];
  id: string;
}) {
  const points = samples.length >= 2 ? samples : [0, ...samples];
  const width = 180;
  const height = 36;
  const maxIndex = Math.max(1, points.length - 1);

  const coords = points.map((pct, index) => {
    const x = (index / maxIndex) * width;
    const clamped = Math.max(0, Math.min(100, pct));
    const y = height - (clamped / 100) * (height - 4) - 2;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const linePoints = coords.join(" ");
  const areaPath = `M 0,${height} L ${coords.join(" L ")} L ${width},${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-9 w-full overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.24" />
          <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${id})`} />
      <polyline
        fill="none"
        stroke="var(--primary)"
        strokeWidth="1.75"
        strokeLinejoin="round"
        strokeLinecap="round"
        points={linePoints}
      />
    </svg>
  );
}

export function DisplaySelector({
  monitors,
  wallpapers,
  selected,
  onSelect,
  onPauseTarget,
  onClearTarget,
  telemetry,
  cpuHistory,
  ramHistory,
  daemonRunning,
  pending,
}: DisplaySelectorProps) {
  const cpuPct = telemetry ? Math.round(telemetry.cpu * 100) : null;
  const ramPct = telemetry ? Math.round(telemetry.ram_fraction * 100) : null;
  const anyPlaying = wallpapers.some((w) => w.state === "playing");
  const anyPaused = wallpapers.some((w) => w.state === "paused");

  return (
    <div className="space-y-6">
      {/* Telemetry Tiered Hierarchy */}
      <section aria-label="Engine and system telemetry" className="grid gap-4 md:grid-cols-12">
        {/* Tier 1 Hero Card */}
        <div className="glass-panel flex flex-col justify-between rounded-[var(--radius-lg)] border border-primary/25 bg-primary-tint p-5 md:col-span-5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Compositor engine</p>
              <p className="mt-1 tabular-nums text-3xl font-bold tracking-tight text-foreground">
                {daemonRunning
                  ? `${monitors.length} ${monitors.length === 1 ? "output" : "outputs"}`
                  : "Offline"}
              </p>
            </div>
            <Badge tone={daemonRunning ? "success" : "danger"} dot>
              {daemonRunning ? "Connected" : "Stopped"}
            </Badge>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span>
                Power:{" "}
                <strong className="font-medium text-foreground">
                  {telemetry
                    ? telemetry.on_battery
                      ? `Battery ${Math.round(telemetry.battery * 100)}%`
                      : telemetry.charging
                        ? `Charging (${Math.round(telemetry.battery * 100)}%)`
                        : "AC power"
                    : "Unknown"}
                </strong>
              </span>
              <span>
                Focus:{" "}
                <strong className="font-medium text-foreground">
                  {telemetry?.fullscreen ? "Fullscreen detected" : "Desktop clear"}
                </strong>
              </span>
            </div>

            {wallpapers.length > 0 ? (
              <div className="flex items-center gap-1.5">
                {anyPlaying ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => onPauseTarget({ kind: "all" }, true)}
                  >
                    <IconPause size={13} />
                    <span>Pause all</span>
                  </Button>
                ) : anyPaused ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => onPauseTarget({ kind: "all" }, false)}
                  >
                    <IconPlay size={13} />
                    <span>Resume all</span>
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* Tier 2 CPU Card */}
        <div className="glass-panel flex flex-col justify-between rounded-[var(--radius-lg)] border p-5 md:col-span-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <IconCpu size={14} />
              CPU load
            </span>
            <span className="tabular-nums text-2xl font-bold tracking-tight text-foreground">
              {cpuPct !== null ? `${cpuPct}%` : "N/A"}
            </span>
          </div>
          <div className="mt-2">
            <Sparkline samples={cpuHistory} id="iris-cpu-spark" />
          </div>
          <p className="mt-1 tabular-nums text-xs text-muted-foreground">
            {telemetry
              ? `${telemetry.cores.length} logical cores sampled every 1s`
              : "Waiting for telemetry"}
          </p>
        </div>

        {/* Tier 2 Memory & Net Card */}
        <div className="glass-panel flex flex-col justify-between rounded-[var(--radius-lg)] border p-5 md:col-span-3">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Memory</span>
            <span className="tabular-nums text-2xl font-bold tracking-tight text-foreground">
              {ramPct !== null ? `${ramPct}%` : "N/A"}
            </span>
          </div>
          <div className="mt-2">
            <div className="h-2 w-full overflow-hidden rounded-full bg-surface-3">
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-300"
                style={{ width: `${ramPct ?? 0}%` }}
              />
            </div>
            <p className="mt-1.5 tabular-nums text-xs text-muted-foreground">
              {telemetry
                ? `${formatBytes(telemetry.ram_used)} / ${formatBytes(telemetry.ram_total)}`
                : "Unavailable"}
            </p>
          </div>
          <p className="mt-2 tabular-nums text-xs text-muted-foreground">
            {telemetry
              ? `Net Rx ${Math.round(telemetry.net_rx * 100)}% · Tx ${Math.round(telemetry.net_tx * 100)}%`
              : `Samples: ${ramHistory.length}`}
          </p>
        </div>
      </section>

      {/* Spatial Display Arrangement */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Physical display topology</h2>
            <p className="text-xs text-muted-foreground">
              Select a display to target it, or control active wallpaper playback per output.
            </p>
          </div>
          <Button
            variant={selected.kind === "all" ? "primary" : "outline"}
            size="sm"
            onClick={() => onSelect({ kind: "all" })}
          >
            Target all displays
          </Button>
        </div>

        {monitors.length === 0 ? (
          <EmptyState
            icon={<IconDisplay size={20} />}
            title="No connected displays reported"
            description="Display connectors appear automatically once iris-daemon connects to your Wayland or desktop compositor."
          />
        ) : (
          <>
            <div className="glass-panel flex flex-wrap items-end justify-center gap-4 rounded-[var(--radius-lg)] border p-6">
              {monitors.map((monitor) => {
                const target: MonitorTarget = { kind: "connector", name: monitor.connector };
                const isTargeted =
                  selected.kind === "all" ||
                  (selected.kind === "connector" && selected.name === monitor.connector);
                const assigned = wallpaperFor(monitor.connector, wallpapers);
                const aspect = monitor.width_px / Math.max(1, monitor.height_px);
                const frameHeight = 112;
                const frameWidth = Math.round(Math.min(260, Math.max(120, frameHeight * aspect)));

                return (
                  <button
                    key={monitor.connector}
                    type="button"
                    onClick={() => onSelect(target)}
                    style={{ width: frameWidth, height: frameHeight }}
                    className={`glass-panel relative flex flex-col justify-between rounded-[var(--radius-md)] border-2 p-3 text-left transition-[border-color,box-shadow,transform] duration-150 ${
                      isTargeted
                        ? "border-primary shadow-md"
                        : "border-border-strong/60 hover:border-border-strong"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {monitor.connector}
                      </span>
                      {monitor.primary ? (
                        <span className="rounded bg-primary-tint px-1.5 py-0.5 text-[10px] font-medium text-primary-ink">
                          Primary
                        </span>
                      ) : null}
                    </div>
                    <div>
                      <p className="truncate text-xs font-medium text-foreground">
                        {assigned ? wallpaperDisplayTitle(assigned.id) : "Empty"}
                      </p>
                      <p className="tabular-nums font-mono text-[10px] text-muted-foreground">
                        {monitor.width_px}×{monitor.height_px}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {monitors.map((monitor) => {
                const target: MonitorTarget = { kind: "connector", name: monitor.connector };
                const assigned = wallpaperFor(monitor.connector, wallpapers);
                const isSelected =
                  selected.kind === "connector" && selected.name === monitor.connector;
                const refresh = formatRefreshHz(monitor.refresh_millihz);
                const isPaused = assigned?.state === "paused";
                const isFailed = assigned?.state === "failed";

                return (
                  <article
                    key={monitor.connector}
                    className={`glass-panel flex flex-col justify-between rounded-[var(--radius-lg)] border p-5 transition-colors ${
                      isSelected ? "border-primary ring-1 ring-primary" : ""
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-primary-ink">
                              {monitor.connector}
                            </span>
                            {monitor.primary ? <Badge tone="accent">Primary</Badge> : null}
                          </div>
                          <h3 className="mt-1 truncate text-base font-semibold text-foreground">
                            {monitor.name}
                          </h3>
                          <p className="mt-0.5 tabular-nums font-mono text-xs text-muted-foreground">
                            {monitor.width_px} × {monitor.height_px}
                            {monitor.scale !== 1 ? ` · ${monitor.scale}× scale` : ""}
                            {refresh ? ` · ${refresh}` : ""}
                          </p>
                        </div>

                        {assigned ? (
                          <Badge
                            tone={isFailed ? "danger" : isPaused ? "warning" : "success"}
                            dot
                          >
                            {assigned.state === "playing"
                              ? "Playing"
                              : assigned.state === "paused"
                                ? "Paused"
                                : "Failed"}
                          </Badge>
                        ) : (
                          <Badge tone="neutral">Idle</Badge>
                        )}
                      </div>

                      <div className="mt-4 rounded-[var(--radius-md)] border border-border bg-surface-2/60 px-3 py-2.5">
                        <p className="text-xs font-medium text-muted-foreground">
                          Assigned wallpaper
                        </p>
                        <p className="mt-0.5 truncate text-sm font-medium text-foreground">
                          {assigned ? wallpaperDisplayTitle(assigned.id) : "Desktop default"}
                        </p>
                        {assigned?.message ? (
                          <p
                            className={`mt-1 text-xs ${
                              assigned.state === "failed"
                                ? "text-destructive"
                                : "text-muted-foreground"
                            }`}
                          >
                            {assigned.message}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                      <Button
                        size="sm"
                        variant={isSelected ? "primary" : "outline"}
                        onClick={() => onSelect(target)}
                      >
                        {isSelected ? "Targeted" : "Select output"}
                      </Button>

                      <div className="flex items-center gap-1.5">
                        {assigned ? (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={pending}
                              onClick={() => onPauseTarget(target, !isPaused)}
                            >
                              {isPaused ? <IconPlay size={13} /> : <IconPause size={13} />}
                              <span>{isPaused ? "Resume" : "Pause"}</span>
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              disabled={pending}
                              onClick={() => onClearTarget(target)}
                            >
                              <IconStop size={13} />
                              <span>Clear</span>
                            </Button>
                          </>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
