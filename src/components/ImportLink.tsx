import { useMemo, useState, type FormEvent } from "react";
import { errorText, importMediaUrl, inspectPackage } from "../api";
import type { Inspection } from "../types";
import { formatBytes, kindLabel } from "../types";
import { IconCheckCircle, IconKind, IconLink, IconPlay } from "./ui/Icons";
import { Badge, Button, ErrorBanner } from "./ui/Primitives";
import { t, type Language } from "../i18n";

interface ImportLinkProps {
  language: Language;
  onImported: (inspection: Inspection) => void;
  onApplyImported: (inspection: Inspection) => void;
}

export function ImportLink({ language, onImported, onApplyImported }: ImportLinkProps) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ inspection: Inspection; bytes: number } | null>(null);

  const clientWarning = useMemo(() => {
    const trimmed = url.trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") {
        return t(language, "imp.warnHttps");
      }
      if (parsed.username || parsed.password) {
        return t(language, "imp.warnCreds");
      }
      return null;
    } catch {
      return t(language, "imp.warnComplete");
    }
  }, [url, language]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError(t(language, "imp.paste"));
      return;
    }
    if (clientWarning) {
      setError(clientWarning);
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const saved = await importMediaUrl(trimmed);
      const inspection = await inspectPackage(saved.path);
      setResult({ inspection, bytes: saved.bytes });
      onImported(inspection);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <form
        onSubmit={(event) => void onSubmit(event)}
        className="glass-panel space-y-4 rounded-[var(--radius-lg)] border p-6"
      >
        <div>
          <h2 className="text-base font-semibold text-foreground">{t(language, "imp.title")}</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t(language, "imp.hint")}{" "}
            <span className="font-mono">{t(language, "imp.folder")}</span>.
          </p>
        </div>

        <div>
          <label htmlFor="import-media-url" className="block text-xs font-medium text-muted-foreground">
            {t(language, "imp.label")}
          </label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <div className="relative min-w-[240px] flex-1">
              <IconLink
                size={15}
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
              />
              <input
                id="import-media-url"
                type="url"
                value={url}
                placeholder={t(language, "imp.placeholder")}
                onChange={(event) => {
                  setUrl(event.currentTarget.value);
                  if (error) setError(null);
                }}
                spellCheck={false}
                className="h-10 w-full rounded-[var(--radius-md)] border border-border bg-input pr-3 pl-9 font-mono text-xs text-foreground placeholder:text-muted-foreground"
              />
            </div>
            <Button type="submit" variant="primary" size="lg" disabled={busy}>
              {busy ? t(language, "imp.downloading") : t(language, "imp.download")}
            </Button>
          </div>
          {clientWarning && url.trim().length > 0 ? (
            <p className="mt-1.5 text-xs text-warning">{clientWarning}</p>
          ) : null}
        </div>

        {error ? <ErrorBanner title={t(language, "imp.failedTitle")} message={error} /> : null}
      </form>

      {result ? (
        <section className="glass-panel overflow-hidden rounded-[var(--radius-lg)] border border-success/40">
          <div className="flex items-center justify-between gap-3 border-b border-border bg-success-tint px-5 py-3">
            <span className="flex items-center gap-2 text-sm font-semibold text-success">
              <IconCheckCircle size={16} />
              {t(language, "imp.saved")}
            </span>
            <span className="tabular-nums font-mono text-xs text-foreground">
              {formatBytes(result.bytes)}
            </span>
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-[200px_1fr]">
            <div className="flex aspect-video items-center justify-center overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface-2">
              {result.inspection.preview_data_url ? (
                <img
                  src={result.inspection.preview_data_url}
                  alt={result.inspection.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <IconKind kind={result.inspection.kind} size={24} />
              )}
            </div>
            <div className="flex min-w-0 flex-col justify-between gap-3">
              <div>
                <Badge tone="accent">{kindLabel(result.inspection.kind, language)}</Badge>
                <h3 className="mt-2 truncate text-base font-semibold text-foreground">
                  {result.inspection.title}
                </h3>
                <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
                  {result.inspection.path}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => onApplyImported(result.inspection)}
                >
                  <IconPlay size={13} />
                  <span>{t(language, "imp.applyNow")}</span>
                </Button>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <section className="glass-panel rounded-[var(--radius-lg)] border p-5 text-xs text-muted-foreground">
        <h3 className="text-sm font-semibold text-foreground">{t(language, "imp.requirements")}</h3>
        <ul className="mt-2.5 list-disc space-y-1.5 pl-4 leading-relaxed">
          <li>{t(language, "imp.req1")}</li>
          <li>{t(language, "imp.req2")}</li>
          <li>{t(language, "imp.req3")}</li>
        </ul>
      </section>
    </div>
  );
}
