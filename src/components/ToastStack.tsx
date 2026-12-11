import type { ToastItem } from "../hooks/useToasts";
import { IconAlert, IconCheckCircle, IconClose } from "./ui/Icons";
import { t, type Language } from "../i18n";

interface ToastStackProps {
  language: Language;
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

const toneBorders: Record<ToastItem["tone"], string> = {
  info: "border-border-strong",
  success: "border-success/40",
  warning: "border-warning/40",
  error: "border-destructive/50",
};

function toneIcon(tone: ToastItem["tone"]) {
  if (tone === "success") {
    return <IconCheckCircle size={16} className="mt-0.5 shrink-0 text-success" />;
  }
  if (tone === "error") {
    return <IconAlert size={16} className="mt-0.5 shrink-0 text-destructive" />;
  }
  if (tone === "warning") {
    return <IconAlert size={16} className="mt-0.5 shrink-0 text-warning" />;
  }
  return <IconCheckCircle size={16} className="mt-0.5 shrink-0 text-primary-ink" />;
}

export function ToastStack({ language, toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label={t(language, "toast.notifications")}
      className="pointer-events-none fixed right-4 bottom-16 z-50 flex w-88 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === "error" ? "alert" : "status"}
          className={`glass-overlay pointer-events-auto flex items-start justify-between gap-3 rounded-[var(--radius-md)] border px-3.5 py-3 ${toneBorders[toast.tone]}`}
        >
          <div className="flex min-w-0 items-start gap-2.5">
            {toneIcon(toast.tone)}
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">{toast.title}</p>
              {toast.detail ? (
                <p className="mt-0.5 break-words text-xs text-muted-foreground">{toast.detail}</p>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            aria-label={t(language, "toast.dismiss", { title: toast.title })}
            onClick={() => onDismiss(toast.id)}
            className="flex size-6 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-surface-2 hover:text-foreground"
          >
            <IconClose size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
