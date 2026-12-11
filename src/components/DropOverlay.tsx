import { useEffect, useState } from "react";
import { IconUpload } from "./ui/Icons";
import { t, type Language } from "../i18n";

interface DropOverlayProps {
  language: Language;
  onDropPaths: (paths: string[]) => void;
}

export function DropOverlay({ language, onDropPaths }: DropOverlayProps) {
  const [hovering, setHovering] = useState(false);

  useEffect(() => {
    let stopped = false;
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        const { getCurrentWebview } = await import("@tauri-apps/api/webview");
        const stop = await getCurrentWebview().onDragDropEvent((event) => {
          if (event.payload.type === "enter") setHovering(true);
          if (event.payload.type === "leave") setHovering(false);
          if (event.payload.type === "drop") {
            setHovering(false);
            if (event.payload.paths.length > 0) {
              onDropPaths(event.payload.paths);
            }
          }
        });
        if (stopped) stop();
        else unlisten = stop;
      } catch {
        // Vite browser preview has no native Tauri drag-drop bridge.
      }
    })();

    return () => {
      stopped = true;
      unlisten?.();
    };
  }, [onDropPaths]);

  if (!hovering) return null;

  return (
    <div
      aria-live="assertive"
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 p-6 backdrop-blur-md"
    >
      <div className="glass-overlay flex max-w-md flex-col items-center rounded-[var(--radius-lg)] border-2 border-dashed border-primary px-10 py-10 text-center">
        <div className="flex size-12 items-center justify-center rounded-[var(--radius-md)] bg-primary-tint text-primary-ink">
          <IconUpload size={22} />
        </div>
        <h2 className="mt-4 text-base font-semibold text-foreground">
          {t(language, "drop.title")}
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {t(language, "drop.hint")}
        </p>
      </div>
    </div>
  );
}
