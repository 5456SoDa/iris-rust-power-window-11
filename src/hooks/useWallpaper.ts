import { useCallback, useState } from "react";
import { applyWallpaper, clearWallpaper, errorText, setPaused } from "../api";
import type { MonitorTarget, WallpaperConfig } from "../types";

export function useWallpaper() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (action: () => Promise<void>) => {
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      const text = errorText(err);
      setError(text);
      throw err;
    } finally {
      setPending(false);
    }
  }, []);

  return {
    pending,
    error,
    clearError: () => setError(null),
    apply: (target: MonitorTarget, config: WallpaperConfig) =>
      run(() => applyWallpaper(target, config)),
    clear: (target: MonitorTarget) => run(() => clearWallpaper(target)),
    pause: (target: MonitorTarget, paused: boolean) =>
      run(() => setPaused(target, paused)),
  };
}
