import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Layers,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { reorderArray, usePointerReorder } from "../../hooks/usePointerReorder";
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
    renameEnvironment,
    duplicateEnvironment,
    deleteEnvironment,
    addConsoleLog,
    requestConfirm,
    showToast,
    saveEnvTriggerCount,
  } = useWorkbenchStore();

  const [showCreate, setShowCreate] = useState(false);
  const [creatingName, setCreatingName] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [draftName, setDraftName] = useState("");
  const [draftVars, setDraftVars] = useState<EnvVariable[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);
  const lastSaveTriggerRef = useRef(saveEnvTriggerCount);

  const { dragState, startDrag } = usePointerReorder({
    dataAttr: "data-env-modal-var-index",
    onReorder: (from, to) => setDraftVars((prev) => reorderArray(prev, from, to)),
  });

  const activeEnv = environments.find((e) => e.id === activeEnvironmentId) ?? null;

  const isDirty = (() => {
    if (!activeEnv) return false;
    if ((draftName.trim() || activeEnv.name) !== activeEnv.name) return true;
    const cleaned = draftVars.filter(
      (v) => v.key.trim() !== "" || v.initialValue !== "" || v.currentValue !== "",
    );
    if (cleaned.length !== activeEnv.variables.length) return true;
    return cleaned.some((v, i) => {
      const orig = activeEnv.variables[i];
      return (
        v.id !== orig.id ||
        v.key !== orig.key ||
        v.initialValue !== orig.initialValue ||
        v.currentValue !== orig.currentValue ||
        v.enabled !== orig.enabled ||
        Boolean(v.secret) !== Boolean(orig.secret)
      );
    });
  })();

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
      if (e.key === "Escape") {
        if (useWorkbenchStore.getState().confirmDialog) return;
        if (renamingId) {
          setRenamingId(null);
          return;
        }
        setEnvModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [envModalOpen, setEnvModalOpen, renamingId]);

  useEffect(() => {
    if (!envModalOpen) {
      lastSaveTriggerRef.current = saveEnvTriggerCount;
      return;
    }
    if (saveEnvTriggerCount !== lastSaveTriggerRef.current) {
      lastSaveTriggerRef.current = saveEnvTriggerCount;
      if (!activeEnv || !isDirty) return;
      const cleaned = draftVars.filter(
        (v) => v.key.trim() !== "" || v.initialValue !== "" || v.currentValue !== "",
      );
      const savedName = draftName.trim() || activeEnv.name;
      updateEnvironment({
        ...activeEnv,
        name: savedName,
        variables: cleaned,
      });
      setSavedNotice(true);
      addConsoleLog("info", `Saved active environment "${savedName}".`);
      showToast(`Saved environment "${savedName}"`, "success");
      setTimeout(() => setSavedNotice(false), 1200);
    }
  }, [
    saveEnvTriggerCount,
    envModalOpen,
    activeEnv,
    isDirty,
    draftName,
    draftVars,
    updateEnvironment,
    addConsoleLog,
    showToast,
  ]);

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
    setShowCreate(false);
    addConsoleLog("info", `Created and activated environment "${name}".`);
    showToast(`Created environment "${name}"`, "success");
  };

  const startRename = (env: Environment) => {
    setRenamingId(env.id);
    setRenameDraft(env.name);
  };

  const commitRename = () => {
    if (renamingId && renameDraft.trim()) {
      renameEnvironment(renamingId, renameDraft);
    }
    setRenamingId(null);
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

  const confirmDeleteEnv = (env: Environment) => {
    requestConfirm({
      title: `Delete environment "${env.name}"?`,
      message: "All variables inside this environment will be permanently deleted.",
      confirmLabel: "Delete",
      onConfirm: () => {
        deleteEnvironment(env.id);
        addConsoleLog("info", `Deleted environment "${env.name}".`);
      },
    });
  };

  const handleSaveActive = () => {
    if (!activeEnv || !isDirty) return;
    const cleaned = draftVars.filter(
      (v) => v.key.trim() !== "" || v.initialValue !== "" || v.currentValue !== "",
    );
    const savedName = draftName.trim() || activeEnv.name;
    updateEnvironment({
      ...activeEnv,
      name: savedName,
      variables: cleaned,
    });
    setSavedNotice(true);
    addConsoleLog("info", `Saved active environment "${savedName}".`);
    showToast(`Saved environment "${savedName}"`, "success");
    setTimeout(() => setSavedNotice(false), 1200);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setEnvModalOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Active Environment Quick Edit"
        className="vz-modal flex h-[520px] max-h-[85vh] w-full max-w-[840px] flex-col overflow-hidden rounded-[20px] text-xs"
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[var(--vz-border-card)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              <Layers className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">
                Active Environment
              </h2>
              <p className="text-xs text-[var(--vz-text-muted)]">
                Switch environments or quick-edit variables
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close environment dialog"
            onClick={() => setEnvModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-[235px_1fr] overflow-hidden">
          {/* Left sidebar: Environments list (aligned with EnvironmentsView) */}
          <div className="flex min-h-0 flex-col gap-3 border-r border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--vz-text-primary)]">Environments</span>
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="inline-flex h-7 items-center gap-1 rounded-xl bg-[var(--vz-primary-soft)] px-2.5 text-xs font-semibold text-[var(--vz-primary)] transition-colors hover:bg-[var(--vz-primary)] hover:text-[var(--vz-on-primary)]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>New Env</span>
              </button>
            </div>

            {showCreate && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleCreateEnv();
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  autoFocus
                  value={creatingName}
                  onChange={(e) => setCreatingName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setShowCreate(false);
                      setCreatingName("");
                    }
                  }}
                  placeholder="Environment name..."
                  className="h-8 min-w-0 flex-1 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-2.5 text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                />
                <button
                  type="submit"
                  aria-label="Create environment"
                  className="vz-btn-primary h-8 shrink-0 rounded-xl px-3 text-xs font-semibold"
                >
                  Add
                </button>
              </form>
            )}

            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
              <button
                type="button"
                onClick={() => setActiveEnvironment(null)}
                className={`w-full rounded-xl px-3 py-2 text-left font-semibold transition-colors ${
                  activeEnvironmentId === null
                    ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                    : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)]"
                }`}
              >
                No Environment
              </button>
              {environments.map((env) => {
                const isRenaming = renamingId === env.id;
                const isActive = activeEnvironmentId === env.id;
                return (
                  <div
                    key={env.id}
                    className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 transition-colors ${
                      isActive
                        ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                        : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)]"
                    }`}
                  >
                    {isRenaming ? (
                      <input
                        autoFocus
                        aria-label={`Rename environment ${env.name}`}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename();
                          if (e.key === "Escape") {
                            e.stopPropagation();
                            setRenamingId(null);
                          }
                        }}
                        className="h-6 min-w-0 flex-1 rounded-md border border-[var(--vz-primary-brand)] bg-[var(--vz-surface)] px-1.5 text-xs font-semibold text-[var(--vz-text-primary)] outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveEnvironment(env.id)}
                        onDoubleClick={() => startRename(env)}
                        className="min-w-0 flex-1 truncate text-left font-semibold"
                      >
                        {env.name}
                      </button>
                    )}

                    {!isRenaming && (
                      <>
                        <span className="rounded-full bg-[var(--vz-surface)] px-2 py-0.5 font-mono text-[10px] text-[var(--vz-text-muted)] group-hover:hidden">
                          {env.variables.length}
                        </span>
                        <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                          <button
                            type="button"
                            aria-label={`Rename environment ${env.name}`}
                            title="Rename environment"
                            onClick={(e) => {
                              e.stopPropagation();
                              startRename(env);
                            }}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-primary)]"
                          >
                            <Pencil className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Duplicate environment ${env.name}`}
                            title="Duplicate environment"
                            onClick={(e) => {
                              e.stopPropagation();
                              duplicateEnvironment(env.id);
                            }}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-primary)]"
                          >
                            <Copy className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete environment ${env.name}`}
                            title="Delete environment"
                            onClick={(e) => {
                              e.stopPropagation();
                              confirmDeleteEnv(env);
                            }}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-md text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
                          >
                            <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right pane: Variable editor */}
          <div className="flex min-h-0 flex-col gap-3 overflow-hidden p-5">
            {!activeEnv ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
                <p className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                  No active environment selected
                </p>
                <p className="max-w-xs text-[11px] text-[var(--vz-text-muted)]">
                  Select an environment on the left or click <strong>+ New Env</strong> to manage{" "}
                  <code className="font-mono text-[var(--vz-primary)]">{"{{variables}}"}</code>.
                </p>
              </div>
            ) : (
              <>
                <div className="flex shrink-0 items-center gap-2">
                  <label
                    htmlFor="env-quick-name"
                    className="text-xs font-semibold text-[var(--vz-text-secondary)]"
                  >
                    Name
                  </label>
                  <input
                    id="env-quick-name"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    className="h-9 min-w-0 flex-1 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-semibold text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                  />
                  <button
                    type="button"
                    onClick={addVarRow}
                    className="vz-btn-pill inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-3.5 font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} /> Add Var
                  </button>
                </div>

                <div className="grid shrink-0 grid-cols-[24px_20px_1fr_1fr_1fr_28px_28px] items-center gap-2 border-b border-[var(--vz-border-card)] pb-2 text-[11px] font-semibold text-[var(--vz-text-muted)]">
                  <span />
                  <span />
                  <span>Variable</span>
                  <span>Initial Value</span>
                  <span>Current Value</span>
                  <span className="text-center" title="Secret">
                    Sec
                  </span>
                  <span />
                </div>

                <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                  {draftVars.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] py-8 text-center text-xs text-[var(--vz-text-muted)]">
                      No variables yet. Click <strong>+ Add Var</strong> to define one.
                    </div>
                  ) : (
                    draftVars.map((v, idx) => {
                      const isSecret = Boolean(v.secret);
                      const isDragging = dragState?.from === idx;
                      const isDropOver =
                        dragState !== null && dragState.over === idx && dragState.from !== idx;
                      return (
                        <div
                          key={v.id}
                          data-env-modal-var-index={idx}
                          style={
                            isDropOver
                              ? dragState!.position === "before"
                                ? { boxShadow: "inset 0 2px 0 0 var(--vz-primary-brand)" }
                                : { boxShadow: "inset 0 -2px 0 0 var(--vz-primary-brand)" }
                              : undefined
                          }
                          className={`grid grid-cols-[24px_20px_1fr_1fr_1fr_28px_28px] items-center gap-2 rounded-xl py-0.5 transition-colors ${
                            isDragging ? "opacity-45" : ""
                          } ${isDropOver ? "bg-[var(--vz-primary-soft)]/50" : ""}`}
                        >
                          <button
                            type="button"
                            aria-label={`Drag to reorder ${v.key || "variable"}`}
                            title="Drag to reorder"
                            onPointerDown={(e) => startDrag(idx, e)}
                            onMouseDown={(e) => startDrag(idx, e)}
                            className="inline-flex h-6 w-6 touch-none cursor-grab select-none items-center justify-center rounded-md text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] active:cursor-grabbing"
                          >
                            <GripVertical className="pointer-events-none h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                          <input
                            type="checkbox"
                            checked={v.enabled}
                            onChange={(e) => patchVarRow(v.id, { enabled: e.target.checked })}
                            className="h-4 w-4 rounded accent-[var(--vz-primary)]"
                          />
                          <input
                            value={v.key}
                            onChange={(e) => patchVarRow(v.id, { key: e.target.value })}
                            placeholder="baseUrl"
                            className="h-8 min-w-0 w-full rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-2.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                          />
                          <input
                            type={isSecret ? "password" : "text"}
                            value={v.initialValue}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              const shouldSyncCurrent =
                                !v.currentValue || v.currentValue === v.initialValue;
                              patchVarRow(v.id, {
                                initialValue: nextVal,
                                ...(shouldSyncCurrent ? { currentValue: nextVal } : {}),
                              });
                            }}
                            placeholder="Shared value"
                            className="h-8 min-w-0 w-full rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-2.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                          />
                          <input
                            type={isSecret ? "password" : "text"}
                            value={v.currentValue}
                            onChange={(e) => patchVarRow(v.id, { currentValue: e.target.value })}
                            placeholder="Local override"
                            className="h-8 min-w-0 w-full rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-2.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                          />
                          <button
                            type="button"
                            aria-label={`Toggle secret for ${v.key || "variable"}`}
                            aria-pressed={isSecret}
                            title={isSecret ? "Secret (masked) — click to unmark" : "Mark as secret"}
                            onClick={() => patchVarRow(v.id, { secret: !isSecret })}
                            className="flex h-7 w-7 items-center justify-center rounded-lg transition-colors"
                            style={
                              isSecret
                                ? {
                                    backgroundColor: "var(--vz-warning-bg)",
                                    color: "var(--vz-warning-fg)",
                                  }
                                : { color: "var(--vz-text-muted)" }
                            }
                          >
                            {isSecret ? (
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
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center justify-between border-t border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-6 py-3.5">
          {activeEnv ? (
            <button
              type="button"
              onClick={() => confirmDeleteEnv(activeEnv)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition-colors"
              style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              Delete Environment
            </button>
          ) : (
            <span className="text-xs text-[var(--vz-text-muted)]">
              Variables resolve as Environment &gt; Global
            </span>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEnvModalOpen(false)}
              className="vz-btn-pill h-9 rounded-xl px-4 font-semibold"
            >
              Close
            </button>
            {activeEnv && (
              <button
                type="button"
                disabled={!isDirty}
                onClick={handleSaveActive}
                className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-5 font-semibold disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                {savedNotice ? "Saved!" : "Save Environment"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
