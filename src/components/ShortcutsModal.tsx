import { useEffect, useRef } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { IconClose, IconKeyboard } from "./ui/Icons";
import { Button } from "./ui/Primitives";

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const shortcuts = [
  { keys: ["Ctrl / Cmd", "1–5"], action: "Switch between Library, Displays, Playlist, Import URL, and Settings" },
  { keys: ["Ctrl / Cmd", "Enter"], action: "Apply inspected wallpaper to selected display target" },
  { keys: ["Ctrl / Cmd", "Right"], action: "Advance to next wallpaper in playlist" },
  { keys: ["Space"], action: "Pause or resume selected display target" },
  { keys: ["/"], action: "Focus library search filter" },
  { keys: ["Shift", "Click"], action: "Select range of images in slideshow builder" },
  { keys: ["?"], action: "Open or close keyboard shortcuts reference" },
  { keys: ["Esc"], action: "Close open dialogs or clear slideshow mode" },
];

export function ShortcutsModal({ open, onClose }: ShortcutsModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcuts-title"
        className="glass-overlay w-full max-w-lg rounded-[var(--radius-lg)] border"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <IconKeyboard size={18} className="text-primary-ink" />
            <h2 id="shortcuts-title" className="text-base font-semibold text-foreground">
              Keyboard shortcuts
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close shortcuts"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-[var(--radius-sm)] text-muted-foreground hover:bg-surface-2 hover:text-foreground"
          >
            <IconClose size={16} />
          </button>
        </div>
        <div className="divide-y divide-border px-5 py-2">
          {shortcuts.map((row) => (
            <div
              key={row.action}
              className="flex items-center justify-between gap-4 py-3 text-sm"
            >
              <span className="text-foreground/90">{row.action}</span>
              <div className="flex shrink-0 items-center gap-1">
                {row.keys.map((key) => (
                  <kbd
                    key={key}
                    className="rounded-[var(--radius-sm)] border border-border-strong bg-surface-2 px-2 py-0.5 font-mono text-xs font-medium text-foreground"
                  >
                    {key}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex justify-end border-t border-border px-5 py-3">
          <Button variant="secondary" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
