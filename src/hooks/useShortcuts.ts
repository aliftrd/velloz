import { useEffect } from "react";

export interface ShortcutHandlers {
  onSend?: () => void;
  onSave?: () => void;
  onNewTab?: () => void;
  onImport?: () => void;
}

export function useShortcuts(handlers: ShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      if (e.key === "Enter" && handlers.onSend) {
        e.preventDefault();
        handlers.onSend();
      } else if (e.key.toLowerCase() === "s" && handlers.onSave) {
        e.preventDefault();
        handlers.onSave();
      } else if (e.key.toLowerCase() === "t" && handlers.onNewTab) {
        e.preventDefault();
        handlers.onNewTab();
      } else if (e.key.toLowerCase() === "i" && handlers.onImport) {
        e.preventDefault();
        handlers.onImport();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers]);
}
