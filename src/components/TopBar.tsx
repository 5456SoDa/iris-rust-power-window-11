import type { MonitorInfo, MonitorTarget, PageId, TelemetryReport } from "../types";
import { targetKey, targetLabel, targetsEqual } from "../types";
import { IconDisplay, IconMenu, IconPlay } from "./ui/Icons";
import { t, type Language, type TranslationKey } from "../i18n";
import { Button } from "./ui/Primitives";

interface TopBarProps {
  page: PageId;
  monitors: MonitorInfo[];
  scope: MonitorTarget;
  onChangeScope: (next: MonitorTarget) => void;
  telemetry: TelemetryReport | null;
  canApply: boolean;
  applyPending: boolean;
  onApply: () => void;
  onOpenMobileNav: () => void;
  onOpenDisplays: () => void;
  language: Language;
}

const pageTitles: Record<PageId, { title: TranslationKey; hint: TranslationKey }> = {
  library: { title: "page.library.title", hint: "page.library.hint" },
  displays: { title: "page.displays.title", hint: "page.displays.hint" },
  playlist: { title: "page.playlist.title", hint: "page.playlist.hint" },
  import: { title: "page.import.title", hint: "page.import.hint" },
  settings: { title: "page.settings.title", hint: "page.settings.hint" },
};

export function TopBar({
  page,
  monitors,
  scope,
  onChangeScope,
  telemetry,
  canApply,
  applyPending,
  onApply,
  onOpenMobileNav,
  onOpenDisplays,
  language,
}: TopBarProps) {
  const meta = pageTitles[page];

  const cpuPct = telemetry ? Math.round(telemetry.cpu * 100) : null;
  const ramPct = telemetry ? Math.round(telemetry.ram_fraction * 100) : null;

  return (
    <header className="glass-chrome flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border px-4 lg:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          aria-label={t(language, "top.openNav")}
          onClick={onOpenMobileNav}
          className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-border bg-surface-1 text-foreground hover:bg-surface-2 md:hidden"
        >
          <IconMenu size={17} />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold tracking-tight text-foreground">
            {t(language, meta.title)}
          </h1>
          <p className="hidden truncate text-xs text-muted-foreground sm:block">
            {t(language, meta.hint)}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        {/* Target display quick switcher */}
        {monitors.length <= 3 ? (
          <div
            role="group"
            aria-label={t(language, "top.targetDisplay")}
            className="hidden items-center gap-0.5 rounded-[var(--radius-md)] border border-border bg-muted/70 p-0.5 lg:inline-flex"
          >
            <button
              type="button"
              onClick={() => onChangeScope({ kind: "all" })}
              className={`h-7 rounded-[calc(var(--radius-md)-2px)] px-2.5 text-xs font-medium transition-colors ${
                scope.kind === "all"
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
{t(language, "top.allDisplays")}
            </button>
            {monitors.map((monitor) => {
              const target: MonitorTarget = { kind: "connector", name: monitor.connector };
              const active = targetsEqual(scope, target);
              return (
                <button
                  key={monitor.connector}
                  type="button"
                  onClick={() => onChangeScope(target)}
                  className={`inline-flex h-7 items-center gap-1.5 rounded-[calc(var(--radius-md)-2px)] px-2.5 font-mono text-xs transition-colors ${
                    active
                      ? "bg-card font-medium text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <span>{monitor.connector}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <label className="hidden items-center gap-1.5 text-xs text-muted-foreground lg:inline-flex">
            <IconDisplay size={14} />
            <select
              aria-label={t(language, "top.targetDisplay")}
              value={targetKey(scope)}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value === "all") {
                  onChangeScope({ kind: "all" });
                } else if (value.startsWith("connector:")) {
                  onChangeScope({ kind: "connector", name: value.slice(10) });
                }
              }}
              className="h-8 rounded-[var(--radius-sm)] border border-border bg-input px-2.5 font-mono text-xs text-foreground"
            >
              <option value="all">{t(language, "top.allCount", { count: monitors.length })}</option>
              {monitors.map((monitor) => (
                <option key={monitor.connector} value={`connector:${monitor.connector}`}>
                  {monitor.connector} · {monitor.width_px}×{monitor.height_px}
                </option>
              ))}
            </select>
          </label>
        )}

        {/* Live telemetry pill linking to Displays */}
        {telemetry ? (
          <button
            type="button"
            onClick={onOpenDisplays}
            title={t(language, "top.telemetryTitle")}
            className="hidden items-center gap-2.5 rounded-[var(--radius-md)] border border-border bg-surface-1 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground xl:inline-flex"
          >
            <span className="tabular-nums font-medium text-foreground">
              CPU {cpuPct}%
            </span>
            <span aria-hidden="true" className="text-border-strong">
              /
            </span>
            <span className="tabular-nums">RAM {ramPct}%</span>
            {telemetry.fullscreen ? (
              <span className="inline-flex items-center gap-1 font-medium text-warning">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
{t(language, "top.fullscreen")}
              </span>
            ) : telemetry.on_battery ? (
              <span className="tabular-nums text-muted-foreground">
                {t(language, "top.battery")} {Math.round(telemetry.battery * 100)}%
              </span>
            ) : null}
          </button>
        ) : null}

        {page === "library" || canApply ? (
          <Button
            variant="primary"
            size="md"
            disabled={!canApply || applyPending}
            onClick={onApply}
            title={t(language, "top.applyTitle")}
          >
            <IconPlay size={14} />
            <span>
              {applyPending ? t(language, "top.applying") : `${t(language, "top.applyTo")} ${targetLabel(scope, language)}`}
            </span>
          </Button>
        ) : null}
      </div>
    </header>
  );
}
