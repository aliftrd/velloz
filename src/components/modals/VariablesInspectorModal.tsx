import { useEffect, useState } from "react";
import { ArrowUpRight, Braces, Check, Copy, Eye, EyeOff, Plus, Search, X } from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function VariablesInspectorModal() {
  const {
    varsInspectorOpen,
    setVarsInspectorOpen,
    environments,
    globals,
    activeEnvironmentId,
    setActiveSidebarView,
    setEnvModalOpen,
  } = useWorkbenchStore();

  const [filter, setFilter] = useState("");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!varsInspectorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setVarsInspectorOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [varsInspectorOpen, setVarsInspectorOpen]);

  if (!varsInspectorOpen) return null;

  const activeEnv = environments.find((e) => e.id === activeEnvironmentId) ?? null;

  const allVars = [
    ...(activeEnv?.variables ?? []).map((v) => ({
      ...v,
      scope: v.secret ? "Secret · Local" : "Environment",
      isSecret: Boolean(v.secret),
    })),
    ...globals.map((v) => ({
      ...v,
      scope: "Global",
      isSecret: Boolean(v.secret),
    })),
  ].filter(
    (v) =>
      !filter.trim() ||
      v.key.toLowerCase().includes(filter.toLowerCase()) ||
      (v.currentValue || v.initialValue).toLowerCase().includes(filter.toLowerCase()),
  );

  const copyValue = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1200);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
      onClick={() => setVarsInspectorOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vars-inspector-title"
        onClick={(e) => e.stopPropagation()}
        className="vz-modal flex w-full max-w-[500px] flex-col gap-4 rounded-3xl p-5 text-xs"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Braces className="h-4 w-4 text-[var(--vz-primary)]" strokeWidth={1.75} />
            <h2
              id="vars-inspector-title"
              className="text-[15px] font-bold text-[var(--vz-text-primary)]"
            >
              Variables Inspector
            </h2>
            <span className="rounded-full bg-[var(--vz-primary-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--vz-primary)]">
              {activeEnv?.name ?? "No Env"}
            </span>
          </div>
          <button
            type="button"
            aria-label="Close variables inspector"
            onClick={() => setVarsInspectorOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex h-9 items-center gap-2 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--vz-text-muted)]" strokeWidth={1.75} />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter variables..."
            className="w-full bg-transparent text-xs text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none"
          />
        </div>

        <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
          {allVars.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--vz-text-muted)]">
              No active variables match your filter.
            </p>
          ) : (
            allVars.map((v) => {
              const val = v.currentValue || v.initialValue;
              const masked = v.isSecret && !revealed[v.id];
              return (
                <div
                  key={v.id}
                  className="grid grid-cols-[1fr_1.4fr_auto] items-center gap-3 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-3 py-2"
                >
                  <div className="flex min-w-0 flex-col">
                    <code className="truncate font-mono text-[13px] font-semibold text-[var(--vz-primary)]">
                      {v.key}
                    </code>
                    <span
                      className="text-[11px] font-medium"
                      style={{
                        color: v.isSecret ? "var(--vz-warning-fg)" : "var(--vz-text-muted)",
                      }}
                    >
                      {v.scope}
                    </span>
                  </div>
                  <code className="truncate font-mono text-xs text-[var(--vz-text-primary)]">
                    {masked ? "••••••••••••••••" : val}
                  </code>
                  <div className="flex items-center gap-1">
                    {v.isSecret ? (
                      <button
                        type="button"
                        aria-label={`Reveal ${v.key}`}
                        onClick={() => setRevealed((r) => ({ ...r, [v.id]: !r[v.id] }))}
                        className="p-1 text-[var(--vz-text-muted)] hover:text-[var(--vz-primary)]"
                      >
                        {masked ? (
                          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Copy ${v.key}`}
                        onClick={() => void copyValue(v.key, val)}
                        className="p-1 text-[var(--vz-text-muted)] hover:text-[var(--vz-primary)]"
                      >
                        {copiedKey === v.key ? (
                          <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                        ) : (
                          <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[var(--vz-border-card)] pt-3">
          <button
            type="button"
            onClick={() => {
              setVarsInspectorOpen(false);
              setEnvModalOpen(true);
            }}
            className="vz-btn-pill inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} /> Quick Edit Env
          </button>
          <button
            type="button"
            onClick={() => {
              setVarsInspectorOpen(false);
              setActiveSidebarView("environments");
            }}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--vz-primary)] hover:underline"
          >
            <span>Manage Environments</span>
            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  );
}
