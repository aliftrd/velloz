import { useEffect } from "react";

export interface ShortcutHandlers {
  onSend?: () => void;
  onSave?: () => void;
  onNewTab?: () => void;
  onCloseTab?: () => void;
  onImport?: () => void;
  onCommandPalette?: () => void;
  onSwitchEnv?: () => void;
}

export function useShortcuts(handlers: ShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (e.key === "Enter" && handlers.onSend) {
        e.preventDefault();
        handlers.onSend();
      } else if (key === "s" && handlers.onSave) {
        e.preventDefault();
        handlers.onSave();
      } else if (key === "w" && handlers.onCloseTab) {
        e.preventDefault();
        handlers.onCloseTab();
      } else if (key === "k" && handlers.onCommandPalette) {
        e.preventDefault();
        handlers.onCommandPalette();
      } else if (key === "e" && handlers.onSwitchEnv) {
        e.preventDefault();
        handlers.onSwitchEnv();
      } else if ((key === "t" || key === "n") && handlers.onNewTab) {
        e.preventDefault();
        handlers.onNewTab();
      } else if (key === "i" && handlers.onImport) {
        e.preventDefault();
        handlers.onImport();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers]);
}
