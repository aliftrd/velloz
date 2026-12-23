import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function ToastContainer() {
  const { toasts, dismissToast } = useWorkbenchStore();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-label="Notifications"
      className="pointer-events-none fixed right-4 bottom-12 z-50 flex flex-col items-end gap-2"
    >
      {toasts.map((toast) => {
        const variant = toast.variant ?? "success";
        return (
          <div
            key={toast.id}
            role="status"
            className="vz-popover pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-4 py-2.5 text-xs font-semibold text-[var(--vz-text-primary)] shadow-lg"
          >
            {variant === "error" ? (
              <AlertCircle
                className="h-4 w-4 shrink-0"
                style={{ color: "var(--vz-danger-fg)" }}
                strokeWidth={2}
              />
            ) : variant === "info" ? (
              <Info
                className="h-4 w-4 shrink-0"
                style={{ color: "var(--vz-primary)" }}
                strokeWidth={2}
              />
            ) : (
              <CheckCircle2
                className="h-4 w-4 shrink-0"
                style={{ color: "var(--vz-success-fg)" }}
                strokeWidth={2}
              />
            )}
            <span className="truncate">{toast.message}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => dismissToast(toast.id)}
              className="ml-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
            >
              <X className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
