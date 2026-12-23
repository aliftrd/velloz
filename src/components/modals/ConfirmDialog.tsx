import { useEffect } from "react";
import { AlertTriangle, X } from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function ConfirmDialog() {
  const { confirmDialog, closeConfirm } = useWorkbenchStore();

  useEffect(() => {
    if (!confirmDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeConfirm();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmDialog, closeConfirm]);

  if (!confirmDialog) return null;

  const handleConfirm = () => {
    const fn = confirmDialog.onConfirm;
    closeConfirm();
    fn();
  };

  const handleSecondary = () => {
    const fn = confirmDialog.onSecondary;
    closeConfirm();
    fn?.();
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeConfirm();
      }}
    >
      <div className="vz-modal flex w-full max-w-md flex-col overflow-hidden rounded-[20px]">
        <div className="flex items-start justify-between gap-3 px-6 pt-5 pb-4">
          <div className="flex items-start gap-3">
            <div
              className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
              style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
            >
              <AlertTriangle className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div className="flex flex-col gap-1">
              <h2
                id="confirm-dialog-title"
                className="text-[15px] font-bold text-[var(--vz-text-primary)]"
              >
                {confirmDialog.title}
              </h2>
              <p
                id="confirm-dialog-desc"
                className="text-xs leading-relaxed text-[var(--vz-text-secondary)]"
              >
                {confirmDialog.message}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cancel confirmation"
            onClick={closeConfirm}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-6 py-3.5">
          <button
            type="button"
            onClick={closeConfirm}
            className="vz-btn-pill h-9 rounded-full px-4 text-xs font-semibold"
          >
            Cancel
          </button>
          {confirmDialog.secondaryLabel && confirmDialog.onSecondary && (
            <button
              type="button"
              onClick={handleSecondary}
              className="vz-btn-primary inline-flex h-9 items-center justify-center rounded-full px-4 text-xs font-semibold"
            >
              {confirmDialog.secondaryLabel}
            </button>
          )}
          <button
            type="button"
            autoFocus
            onClick={handleConfirm}
            className="inline-flex h-9 items-center justify-center rounded-full px-5 text-xs font-semibold text-white transition-opacity hover:opacity-90"
            style={{ backgroundColor: "var(--vz-danger-fg)" }}
          >
            {confirmDialog.confirmLabel ?? "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}
