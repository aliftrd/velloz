import { useEffect } from "react";

export interface ShortcutHandlers {
  onSend?: () => void;
  onSave?: () => void;
  onNewTab?: () => void;
  onCloseTab?: () => void;
  onImport?: () => void;
  onCommandPalette?: () => void;
  onSwitchEnv?: () => void;
  onToggleSidebar?: () => void;
}

export function useShortcuts(handlers: ShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (e.key === "Enter" && handlers.onSend) {
        e.preventDefault();
        if (!e.repeat) handlers.onSend();
      } else if (key === "s" && handlers.onSave) {
        e.preventDefault();
        if (!e.repeat) handlers.onSave();
      } else if (key === "b" && !e.shiftKey && !e.altKey && handlers.onToggleSidebar) {
        e.preventDefault();
        if (!e.repeat) handlers.onToggleSidebar();
      } else if (key === "w" && handlers.onCloseTab) {
        e.preventDefault();
        if (!e.repeat) handlers.onCloseTab();
      } else if (key === "k" && handlers.onCommandPalette) {
        e.preventDefault();
        if (!e.repeat) handlers.onCommandPalette();
      } else if (key === "e" && handlers.onSwitchEnv) {
        e.preventDefault();
        if (!e.repeat) handlers.onSwitchEnv();
      } else if ((key === "t" || key === "n") && handlers.onNewTab) {
        e.preventDefault();
        if (!e.repeat) handlers.onNewTab();
      } else if (key === "i" && handlers.onImport) {
        e.preventDefault();
        if (!e.repeat) handlers.onImport();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers]);
}
