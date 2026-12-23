import { useEffect, useState } from "react";
import { Check, Eye, EyeOff, Layers, Plus, Trash2, X } from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { EnvVariable, Environment } from "../../types/velloz";

export function EnvSwitcherModal() {
  const {
    envModalOpen,
    setEnvModalOpen,
    activeWorkspaceId,
    environments,
    activeEnvironmentId,
    setActiveEnvironment,
    addEnvironment,
    updateEnvironment,
    addConsoleLog,
    requestConfirm,
  } = useWorkbenchStore();

  const [creatingName, setCreatingName] = useState("");
  const [draftName, setDraftName] = useState("");
  const [draftVars, setDraftVars] = useState<EnvVariable[]>([]);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [savedNotice, setSavedNotice] = useState(false);

  const activeEnv = environments.find((e) => e.id === activeEnvironmentId) ?? null;

  useEffect(() => {
    if (!envModalOpen) return;
    if (activeEnv) {
      setDraftName(activeEnv.name);
      setDraftVars(activeEnv.variables.map((v) => ({ ...v })));
    } else {
      setDraftName("");
      setDraftVars([]);
    }
    setSavedNotice(false);
  }, [envModalOpen, activeEnv]);

  useEffect(() => {
    if (!envModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEnvModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [envModalOpen, setEnvModalOpen]);

  if (!envModalOpen) return null;

  const handleCreateEnv = () => {
    const name = creatingName.trim();
    if (!name) return;
    const nextEnv: Environment = {
      id: `env-${Date.now()}`,
      workspaceId: activeWorkspaceId,
      name,
      variables: [
        {
          id: `var-${Date.now()}`,
          key: "base_url",
          initialValue: "https://api.velloz.com/v1",
          currentValue: "https://api.velloz.com/v1",
          enabled: true,
          secret: false,
        },
      ],
      revision: 1,
    };
    addEnvironment(nextEnv);
    setCreatingName("");
    addConsoleLog("info", `Created and activated environment "${name}".`);
  };

  const addVarRow = () => {
    setDraftVars((prev) => [
      ...prev,
      {
        id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        key: "",
        initialValue: "",
        currentValue: "",
        enabled: true,
        secret: false,
      },
    ]);
  };

  const patchVarRow = (id: string, patch: Partial<EnvVariable>) => {
    setDraftVars((prev) => prev.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  };

  const removeVarRow = (v: EnvVariable) => {
    requestConfirm({
      title: `Delete variable "${v.key || "unnamed"}"?`,
      message: "Remove this variable from the active environment?",
      confirmLabel: "Delete",
      onConfirm: () => setDraftVars((prev) => prev.filter((item) => item.id !== v.id)),
    });
  };

  const handleSaveActive = () => {
    if (!activeEnv) return;
    const cleaned = draftVars.filter(
      (v) => v.key.trim() !== "" || v.initialValue !== "" || v.currentValue !== "",
    );
    updateEnvironment({
      ...activeEnv,
      name: draftName.trim() || activeEnv.name,
      variables: cleaned,
    });
    setSavedNotice(true);
    addConsoleLog("info", `Saved active environment "${draftName.trim() || activeEnv.name}".`);
    setTimeout(() => setSavedNotice(false), 1200);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
      onClick={() => setEnvModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Active Environment Quick Edit"
        onClick={(e) => e.stopPropagation()}
        className="vz-modal flex max-h-[85vh] w-full max-w-[860px] flex-col gap-4 overflow-hidden rounded-3xl p-5 text-xs"
      >
        <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] pb-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[var(--vz-primary)]" strokeWidth={1.75} />
            <h2 className="text-base font-bold text-[var(--vz-text-primary)]">
              Active Environment — Switch &amp; Quick Edit
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close environment dialog"
            onClick={() => setEnvModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[210px_1fr] gap-4 overflow-hidden">
          <div className="flex flex-col gap-2 border-r border-[var(--vz-border-card)] pr-4">
            <div className="text-[11px] font-semibold text-[var(--vz-text-muted)]">Environments</div>
            <div className="flex-1 space-y-1 overflow-y-auto">
              <button
                type="button"
                onClick={() => setActiveEnvironment(null)}
                className={`w-full rounded-xl px-3 py-2 text-left font-semibold transition-colors ${
                  activeEnvironmentId === null
                    ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                    : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)]"
                }`}
              >
                No Environment
              </button>
              {environments.map((env) => (
                <button
                  key={env.id}
                  type="button"
                  onClick={() => setActiveEnvironment(env.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left font-semibold transition-colors ${
                    activeEnvironmentId === env.id
                      ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                      : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)]"
                  }`}
                >
                  <span className="truncate">{env.name}</span>
                  <span className="ml-1 rounded-full bg-[var(--vz-surface)] px-2 py-0.5 font-mono text-[10px]">
                    {env.variables.length}
                  </span>
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateEnv();
              }}
              className="flex gap-1.5 border-t border-[var(--vz-border-card)] pt-2"
            >
              <input
                value={creatingName}
                onChange={(e) => setCreatingName(e.target.value)}
                placeholder="New env name..."
                className="h-8 min-w-0 flex-1 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
              />
              <button
                type="submit"
                title="Create environment"
                className="vz-btn-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </form>
          </div>

          <div className="flex min-h-0 flex-col gap-3 overflow-hidden">
            {!activeEnv ? (
              <div className="flex flex-1 items-center justify-center text-[var(--vz-text-muted)]">
                Select or create an environment on the left to quick-edit its variables.
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                    Name
                  </label>
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    className="h-9 flex-1 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-semibold text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
                  />
                  <button
                    type="button"
                    onClick={addVarRow}
                    className="vz-btn-pill inline-flex h-9 items-center gap-1 rounded-full px-3 font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} /> Add Var
                  </button>
                </div>

                <div className="grid grid-cols-[22px_1fr_1fr_1fr_28px_28px] items-center gap-1.5 border-b border-[var(--vz-border-card)] pb-1.5 text-[11px] font-semibold text-[var(--vz-text-muted)]">
                  <span />
                  <span>Variable</span>
                  <span>Initial Value</span>
                  <span>Current Value</span>
                  <span title="Secret">Sec</span>
                  <span />
                </div>

                <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
                  {draftVars.map((v) => {
                    const masked = Boolean(v.secret && !revealedIds[v.id]);
                    return (
                      <div
                        key={v.id}
                        className="grid grid-cols-[22px_1fr_1fr_1fr_28px_28px] items-center gap-1.5 border-b border-[var(--vz-border-card)] pb-1.5"
                      >
                        <input
                          type="checkbox"
                          checked={v.enabled}
                          onChange={(e) => patchVarRow(v.id, { enabled: e.target.checked })}
                          className="h-4 w-4 rounded accent-[var(--vz-primary)]"
                        />
                        <input
                          value={v.key}
                          onChange={(e) => patchVarRow(v.id, { key: e.target.value })}
                          placeholder="KEY"
                          className="h-8 min-w-0 w-full rounded-lg border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-2 font-mono text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                        />
                        <input
                          type={masked ? "password" : "text"}
                          value={v.initialValue}
                          onChange={(e) =>
                            patchVarRow(v.id, {
                              initialValue: e.target.value,
                              currentValue: v.currentValue || e.target.value,
                            })
                          }
                          placeholder="Shared value"
                          className="h-8 min-w-0 w-full rounded-lg border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-2 font-mono text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                        />
                        <input
                          type={masked ? "password" : "text"}
                          value={v.currentValue}
                          onChange={(e) => patchVarRow(v.id, { currentValue: e.target.value })}
                          placeholder="Local override"
                          className="h-8 min-w-0 w-full rounded-lg border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-2 font-mono text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                        />
                        <button
                          type="button"
                          title={
                            v.secret
                              ? "Secret variable (click to toggle visibility)"
                              : "Mark as secret"
                          }
                          onClick={() => {
                            if (!v.secret) {
                              patchVarRow(v.id, { secret: true });
                            } else {
                              setRevealedIds((prev) => ({ ...prev, [v.id]: !prev[v.id] }));
                            }
                          }}
                          className="flex h-7 w-7 items-center justify-center rounded-lg"
                          style={
                            v.secret
                              ? {
                                  backgroundColor: "var(--vz-warning-bg)",
                                  color: "var(--vz-warning-fg)",
                                }
                              : { color: "var(--vz-text-muted)" }
                          }
                        >
                          {masked ? (
                            <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                          ) : (
                            <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${v.key || "variable"}`}
                          onClick={() => removeVarRow(v)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[var(--vz-border-card)] pt-3">
                  <button
                    type="button"
                    onClick={() => setEnvModalOpen(false)}
                    className="vz-btn-pill h-9 rounded-full px-4 font-semibold"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveActive}
                    className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-5 font-semibold"
                  >
                    <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                    {savedNotice ? "Saved!" : "Save Environment"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
