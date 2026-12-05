import { useMemo, useState, type FormEvent } from "react";
import { errorText, importMediaUrl, inspectPackage } from "../api";
import type { Inspection } from "../types";
import { formatBytes, kindLabel } from "../types";
import { IconCheckCircle, IconKind, IconLink, IconPlay } from "./ui/Icons";
import { Badge, Button, ErrorBanner } from "./ui/Primitives";

interface ImportLinkProps {
  onImported: (inspection: Inspection) => void;
  onApplyImported: (inspection: Inspection) => void;
}

export function ImportLink({ onImported, onApplyImported }: ImportLinkProps) {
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
        return "Only https:// URLs are accepted for security.";
      }
      if (parsed.username || parsed.password) {
        return "URLs with embedded credentials are rejected.";
      }
      return null;
    } catch {
      return "Enter a complete URL starting with https://";
    }
  }, [url]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) {
      setError("Paste a direct image or video URL.");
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
        className="space-y-4 rounded-[var(--radius-lg)] border border-border bg-card p-6 shadow-(--shadow-card)"
      >
        <div>
          <h2 className="text-base font-semibold text-foreground">Download direct media URL</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Downloads direct <span className="font-mono">.mp4</span>,{" "}
            <span className="font-mono">.webm</span>, <span className="font-mono">.mov</span>,{" "}
            <span className="font-mono">.mkv</span>, <span className="font-mono">.png</span>,{" "}
            <span className="font-mono">.jpg</span>, <span className="font-mono">.gif</span>, or{" "}
            <span className="font-mono">.bmp</span> files into{" "}
            <span className="font-mono">Wallpaper/Imports</span>.
          </p>
        </div>

        <div>
          <label htmlFor="import-media-url" className="block text-xs font-medium text-muted-foreground">
            Direct HTTPS file address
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
                placeholder="https://example.com/loop.mp4"
                onChange={(event) => {
                  setUrl(event.currentTarget.value);
                  if (error) setError(null);
                }}
                spellCheck={false}
                className="h-10 w-full rounded-[var(--radius-md)] border border-border bg-input pr-3 pl-9 font-mono text-xs text-foreground placeholder:text-muted-foreground"
              />
            </div>
            <Button type="submit" variant="primary" size="lg" disabled={busy}>
              {busy ? "Downloading..." : "Download"}
            </Button>
          </div>
          {clientWarning && url.trim().length > 0 ? (
            <p className="mt-1.5 text-xs text-warning">{clientWarning}</p>
          ) : null}
        </div>

        {error ? <ErrorBanner title="Download failed" message={error} /> : null}
      </form>

      {result ? (
        <section className="overflow-hidden rounded-[var(--radius-lg)] border border-success/40 bg-card shadow-(--shadow-card)">
          <div className="flex items-center justify-between gap-3 border-b border-border bg-success-tint px-5 py-3">
            <span className="flex items-center gap-2 text-sm font-semibold text-success">
              <IconCheckCircle size={16} />
              Saved to local library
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
                <Badge tone="accent">{kindLabel(result.inspection.kind)}</Badge>
                <h3 className="mt-2 truncate text-base font-semibold text-foreground">
                  {result.inspection.title}
                </h3>
                <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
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
                  <span>Apply now</span>
                </Button>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <section className="rounded-[var(--radius-lg)] border border-border bg-card/70 p-5 text-xs text-muted-foreground">
        <h3 className="text-sm font-semibold text-foreground">Download requirements</h3>
        <ul className="mt-2.5 list-disc space-y-1.5 pl-4 leading-relaxed">
          <li>Only HTTPS direct file URLs up to 512 MB are allowed; redirects are checked per hop.</li>
          <li>HTML web pages or gallery pages cannot be scraped automatically; paste the direct file URL.</li>
          <li>Loopback, link-local, private-network hosts, and URLs with embedded credentials are blocked.</li>
        </ul>
      </section>
    </div>
  );
}
