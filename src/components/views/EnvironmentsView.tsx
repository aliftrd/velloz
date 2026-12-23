import { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  FileCode,
  Globe,
  GripVertical,
  Layers,
  Pencil,
  Plus,
  Share,
  Trash2,
  Upload,
} from "lucide-react";
import { reorderArray, usePointerReorder } from "../../hooks/usePointerReorder";
import { exportEnvironmentPostman } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { EnvVariable, Environment } from "../../types/velloz";
import { PingoMascot } from "../shared/PingoMascot";
import { SidebarResizer } from "../shared/SidebarResizer";

export function EnvironmentsView() {
  const {
    activeWorkspaceId,
    environments,
    globals,
    activeEnvironmentId,
    sidebarWidth,
    setActiveEnvironment,
    addEnvironment,
    updateEnvironment,
    renameEnvironment,
    duplicateEnvironment,
    deleteEnvironment,
    updateGlobals,
    setImportModalOpen,
    addConsoleLog,
    requestConfirm,
    showToast,
    saveEnvTriggerCount,
    envModalOpen,
  } = useWorkbenchStore();

  const [selectedId, setSelectedId] = useState<string>(
    activeEnvironmentId ?? environments[0]?.id ?? "globals",
  );
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [creatingName, setCreatingName] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [renamingEnvId, setRenamingEnvId] = useState<string | null>(null);
  const [renameEnvDraft, setRenameEnvDraft] = useState("");
  const [exported, setExported] = useState(false);
  const lastSaveTriggerRef = useRef(saveEnvTriggerCount);

  const isGlobals = selectedId === "globals";
  const selectedEnv: Environment | null = isGlobals
    ? null
    : (environments.find((e) => e.id === selectedId) ?? environments[0] ?? null);

  const variables: EnvVariable[] = isGlobals ? globals : (selectedEnv?.variables ?? []);
  const isActiveEnv = !isGlobals && selectedEnv?.id === activeEnvironmentId;

  useEffect(() => {
    if (envModalOpen) {
      lastSaveTriggerRef.current = saveEnvTriggerCount;
      return;
    }
    if (saveEnvTriggerCount === lastSaveTriggerRef.current) return;
    lastSaveTriggerRef.current = saveEnvTriggerCount;

    if (bulkMode) {
      const parsed: EnvVariable[] = bulkText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line, idx) => {
          const disabled = line.startsWith("//");
          const clean = disabled ? line.slice(2) : line;
          const sep = clean.indexOf(":");
          const key = sep >= 0 ? clean.slice(0, sep).trim() : clean;
          const val = sep >= 0 ? clean.slice(sep + 1).trim() : "";
          return {
            id: `var-b-${Date.now()}-${idx}`,
            key,
            initialValue: val,
            currentValue: val,
            enabled: !disabled,
            secret: false,
          };
        });
      if (isGlobals) {
        updateGlobals(parsed);
        showToast("Saved Globals", "success");
      } else if (selectedEnv) {
        updateEnvironment({ ...selectedEnv, variables: parsed });
        showToast(`Saved environment "${selectedEnv.name}"`, "success");
      }
      setBulkMode(false);
      return;
    }

    if (isGlobals) {
      updateGlobals(globals);
      showToast("Saved Globals", "success");
    } else if (selectedEnv) {
      updateEnvironment(selectedEnv);
      showToast(`Saved environment "${selectedEnv.name}"`, "success");
    }
  }, [
    saveEnvTriggerCount,
    envModalOpen,
    bulkMode,
    bulkText,
    isGlobals,
    globals,
    selectedEnv,
    updateGlobals,
    updateEnvironment,
    showToast,
  ]);

  const commitVariables = (nextVars: EnvVariable[]) => {
    if (isGlobals) {
      updateGlobals(nextVars);
    } else if (selectedEnv) {
      updateEnvironment({ ...selectedEnv, variables: nextVars });
    }
  };

  const { dragState, startDrag } = usePointerReorder({
    dataAttr: "data-env-var-index",
    onReorder: (from, to) => commitVariables(reorderArray(variables, from, to)),
  });

  const addVariableRow = () => {
    commitVariables([
      ...variables,
      {
        id: `var-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        key: "new_var",
        initialValue: "",
        currentValue: "",
        enabled: true,
        secret: false,
      },
    ]);
  };

  const patchVar = (id: string, patch: Partial<EnvVariable>) => {
    commitVariables(variables.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  };

  const deleteVar = (v: EnvVariable) => {
    requestConfirm({
      title: `Delete variable "${v.key || "unnamed"}"?`,
      message: "Requests referencing this variable may fail to resolve until it is recreated.",
      confirmLabel: "Delete",
      onConfirm: () => commitVariables(variables.filter((item) => item.id !== v.id)),
    });
  };

  const handleToggleBulk = () => {
    if (!bulkMode) {
      setBulkText(
        variables.map((v) => `${v.enabled ? "" : "//"}${v.key}:${v.currentValue || v.initialValue}`).join("\n"),
      );
      setBulkMode(true);
    } else {
      const parsed: EnvVariable[] = bulkText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((line, idx) => {
          const disabled = line.startsWith("//");
          const clean = disabled ? line.slice(2) : line;
          const sep = clean.indexOf(":");
          const key = sep >= 0 ? clean.slice(0, sep).trim() : clean;
          const val = sep >= 0 ? clean.slice(sep + 1).trim() : "";
          return {
            id: `var-b-${Date.now()}-${idx}`,
            key,
            initialValue: val,
            currentValue: val,
            enabled: !disabled,
            secret: false,
          };
        });
      commitVariables(parsed);
      setBulkMode(false);
    }
  };

  const handleExport = async () => {
    if (!selectedEnv) return;
    const json = await exportEnvironmentPostman(selectedEnv);
    try {
      await navigator.clipboard.writeText(json);
      setExported(true);
      addConsoleLog("info", `Copied Postman Environment JSON for "${selectedEnv.name}" to clipboard.`);
      setTimeout(() => setExported(false), 1500);
    } catch {
      addConsoleLog("info", `Exported JSON for "${selectedEnv.name}".`);
    }
  };

  const handleCreateEnv = () => {
    const name = creatingName.trim();
    if (!name) return;
    const next: Environment = {
      id: `env-${Date.now()}`,
      workspaceId: activeWorkspaceId,
      name,
      revision: 1,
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
    };
    addEnvironment(next);
    setSelectedId(next.id);
    setCreatingName("");
    setShowCreate(false);
    showToast(`Created environment "${name}"`, "success");
  };

  const commitEnvRename = () => {
    if (renamingEnvId && renameEnvDraft.trim()) {
      renameEnvironment(renamingEnvId, renameEnvDraft);
    }
    setRenamingEnvId(null);
  };

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden p-1 lg:flex-row lg:gap-0">
      {/* Contextual Sidebar */}
      <aside
        aria-label="Environments Explorer"
        style={{ width: `${sidebarWidth}px` }}
        className="vz-card-subtle flex shrink-0 flex-col justify-between gap-2.5 rounded-[20px] p-2.5"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">Environments</h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowCreate((v) => !v)}
                className="inline-flex h-7 items-center gap-1 rounded-xl bg-[var(--vz-primary-soft)] px-2.5 text-xs font-semibold text-[var(--vz-primary)] transition-colors hover:bg-[var(--vz-primary)] hover:text-[var(--vz-on-primary)]"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>New Env</span>
              </button>
              <button
                type="button"
                title="Import Environment"
                onClick={() => setImportModalOpen(true)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-xl text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-text-primary)]"
              >
                <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          {showCreate && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateEnv();
              }}
              className="flex gap-1.5"
            >
              <input
                autoFocus
                value={creatingName}
                onChange={(e) => setCreatingName(e.target.value)}
                placeholder="Environment name..."
                className="h-8 min-w-0 flex-1 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3 text-xs outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
              />
              <button type="submit" className="vz-btn-primary h-8 rounded-full px-3 text-xs font-semibold">
                Add
              </button>
            </form>
          )}

          {/* Pinned: Globals */}
          <div className="flex flex-col gap-1">
            <span className="px-2 text-[11px] font-semibold text-[var(--vz-text-muted)]">Pinned</span>
            <button
              type="button"
              onClick={() => setSelectedId("globals")}
              className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-2 text-left text-xs transition-colors ${
                isGlobals
                  ? "bg-[var(--vz-primary-soft)] font-semibold text-[var(--vz-primary)]"
                  : "font-medium text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)]"
              }`}
            >
              <span className="flex items-center gap-2 truncate">
                <Globe className="h-4 w-4 shrink-0 text-[var(--vz-primary)]" strokeWidth={1.75} />
                <span>Globals</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--vz-text-muted)]">
                {globals.length}
              </span>
            </button>
          </div>

          {/* Workspace Environments */}
          <div className="flex min-h-0 flex-1 flex-col gap-1 border-t border-[var(--vz-border-card)] pt-3">
            <span className="px-2 text-[11px] font-semibold text-[var(--vz-text-muted)]">
              Workspace Environments
            </span>
            <div className="flex flex-1 flex-col gap-1 overflow-y-auto">
              {environments.map((env) => {
                const selected = !isGlobals && selectedEnv?.id === env.id;
                const active = env.id === activeEnvironmentId;
                const isRenaming = renamingEnvId === env.id;
                return (
                  <div
                    key={env.id}
                    className={`group flex items-center justify-between gap-1.5 rounded-2xl px-3 py-2 text-xs transition-colors ${
                      selected
                        ? "bg-[var(--vz-primary-soft)] font-semibold text-[var(--vz-primary)]"
                        : "font-medium text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-text-primary)]"
                    }`}
                  >
                    {isRenaming ? (
                      <input
                        autoFocus
                        aria-label={`Rename environment ${env.name}`}
                        value={renameEnvDraft}
                        onChange={(e) => setRenameEnvDraft(e.target.value)}
                        onBlur={commitEnvRename}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitEnvRename();
                          if (e.key === "Escape") setRenamingEnvId(null);
                        }}
                        className="h-6 min-w-0 flex-1 rounded-md border border-[var(--vz-primary-brand)] bg-[var(--vz-surface)] px-1.5 text-xs font-semibold text-[var(--vz-text-primary)] outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSelectedId(env.id)}
                        onDoubleClick={() => {
                          setRenamingEnvId(env.id);
                          setRenameEnvDraft(env.name);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{
                            backgroundColor: active
                              ? "var(--vz-success-fg)"
                              : "var(--vz-border-subtle)",
                          }}
                        />
                        <span className="truncate">{env.name}</span>
                      </button>
                    )}

                    {!isRenaming && (
                      <>
                        <span className="rounded-full bg-[var(--vz-surface)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--vz-text-muted)] group-hover:hidden">
                          {env.variables.length}
                        </span>
                        <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
                          <button
                            type="button"
                            aria-label={`Rename environment ${env.name}`}
                            title="Rename environment"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingEnvId(env.id);
                              setRenameEnvDraft(env.name);
                            }}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-primary)]"
                          >
                            <Pencil className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Duplicate environment ${env.name}`}
                            title="Duplicate environment"
                            onClick={(e) => {
                              e.stopPropagation();
                              const copy = duplicateEnvironment(env.id);
                              if (copy) setSelectedId(copy.id);
                            }}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-primary)]"
                          >
                            <Copy className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Pingo Local Vault Card */}
        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-2">
          <PingoMascot
            variant="vault"
            size={40}
            className="shrink-0 rounded-xl border border-[var(--vz-border-card)]"
            label="Pingo guarding local secrets"
          />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-semibold text-[var(--vz-text-primary)]">
              Local Vault
            </span>
            <span className="truncate text-[11px] font-medium text-[var(--vz-text-muted)]">
              Current values stay local
            </span>
          </div>
        </div>
      </aside>

      <SidebarResizer ariaLabel="Resize environments sidebar" />

      {/* Main Canvas: Environment Variables Editor */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 overflow-hidden">
        <header className="vz-card flex flex-wrap items-center justify-between gap-2 rounded-[20px] p-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              {isGlobals ? (
                <Globe className="h-5 w-5" strokeWidth={1.75} />
              ) : (
                <Layers className="h-5 w-5" strokeWidth={1.75} />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-lg font-bold text-[var(--vz-text-primary)]">
                {isGlobals ? "Globals" : (selectedEnv?.name ?? "Select Environment")}
              </h1>
              {isActiveEnv && (
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold"
                  style={{ backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: "var(--vz-success-fg)" }}
                  />
                  Active Environment
                </span>
              )}
              {!isGlobals && selectedEnv && !isActiveEnv && (
                <button
                  type="button"
                  onClick={() => setActiveEnvironment(selectedEnv.id)}
                  className="vz-btn-pill h-7 rounded-full px-3 text-xs font-semibold"
                >
                  Set Active
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={addVariableRow}
              className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} /> Add Variable
            </button>
            <button
              type="button"
              onClick={handleToggleBulk}
              className="vz-btn-pill inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
            >
              <FileCode className="h-3.5 w-3.5" strokeWidth={1.75} />
              {bulkMode ? "Table View" : "Bulk Edit"}
            </button>
            {!isGlobals && selectedEnv && (
              <>
                <button
                  type="button"
                  onClick={() => void handleExport()}
                  className="vz-btn-pill inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
                >
                  {exported ? (
                    <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Share className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  {exported ? "Copied JSON" : "Export JSON"}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    requestConfirm({
                      title: `Delete environment "${selectedEnv.name}"?`,
                      message: "All variables inside this environment will be permanently deleted.",
                      confirmLabel: "Delete",
                      onConfirm: () => {
                        deleteEnvironment(selectedEnv.id);
                        setSelectedId("globals");
                      },
                    })
                  }
                  className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors"
                  style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Delete
                </button>
              </>
            )}
          </div>
        </header>

        <div className="vz-card flex min-h-0 flex-1 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5">
          {bulkMode ? (
            <div className="flex min-h-0 flex-1 flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--vz-text-secondary)]">
                  Bulk Edit (KEY:VALUE)
                </span>
                <span className="text-[var(--vz-text-muted)]">One variable per line</span>
              </div>
              <textarea
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                className="min-h-0 flex-1 resize-none rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2.5 font-mono text-[13px] text-[var(--vz-text-primary)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--vz-primary-brand)] focus:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]"
              />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)]">
              {/* Table Header */}
              <div className="grid shrink-0 grid-cols-[32px_28px_minmax(130px,0.9fr)_minmax(180px,1.7fr)_minmax(180px,1.7fr)_72px] items-center gap-2 border-b border-[var(--vz-border-card)] bg-[var(--vz-surface)]/70 px-2.5 py-2 text-[11px] font-semibold text-[var(--vz-text-muted)]">
                <span />
                <span />
                <span>Variable</span>
                <span>Initial Value (Shared)</span>
                <span>Current Value (Local)</span>
                <span className="text-right pr-1">Actions</span>
              </div>

              {/* Scrollable Rows */}
              <div className="min-h-0 flex-1 divide-y divide-[var(--vz-border-card)] overflow-y-auto">
                {variables.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
                    <p className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                      No variables defined yet
                    </p>
                    <p className="text-[11px] text-[var(--vz-text-muted)]">
                      Add variables to reuse values like <code className="font-mono text-[var(--vz-primary)]">{"{{baseUrl}}"}</code> or <code className="font-mono text-[var(--vz-primary)]">{"{{token}}"}</code>.
                    </p>
                    <button
                      type="button"
                      onClick={addVariableRow}
                      className="vz-btn-pill mt-1 inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Add Variable
                    </button>
                  </div>
                ) : (
                  variables.map((v, idx) => {
                    const isSecret = Boolean(v.secret);
                    const isDragging = dragState?.from === idx;
                    const isDropOver =
                      dragState !== null && dragState.over === idx && dragState.from !== idx;
                    return (
                      <div
                        key={v.id}
                        data-env-var-index={idx}
                        style={
                          isDropOver
                            ? {
                                backgroundColor: "var(--vz-primary-soft)",
                                ...(dragState!.position === "before"
                                  ? { borderTop: "2px solid var(--vz-primary-brand)" }
                                  : { borderBottom: "2px solid var(--vz-primary-brand)" }),
                              }
                            : undefined
                        }
                        className={`grid grid-cols-[32px_28px_minmax(130px,0.9fr)_minmax(180px,1.7fr)_minmax(180px,1.7fr)_72px] items-center gap-2 px-2.5 py-1.5 transition-colors hover:bg-[var(--vz-surface)]/50 ${
                          isDragging ? "opacity-45" : ""
                        } ${!v.enabled ? "opacity-55" : ""}`}
                      >
                        <div
                          onPointerDown={(e) => startDrag(idx, e)}
                          onMouseDown={(e) => startDrag(idx, e)}
                          className="flex cursor-grab touch-none select-none items-center justify-center active:cursor-grabbing"
                        >
                          <button
                            type="button"
                            aria-label={`Drag to reorder ${v.key || "variable"}`}
                            title="Drag to reorder"
                            className="inline-flex h-7 w-7 cursor-grab items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface)] active:cursor-grabbing"
                          >
                            <GripVertical className="pointer-events-none h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>

                        <div className="flex items-center justify-center">
                          <input
                            type="checkbox"
                            aria-label={`Enable ${v.key || "variable"}`}
                            checked={v.enabled}
                            onChange={(e) => patchVar(v.id, { enabled: e.target.checked })}
                            className="h-4 w-4 rounded accent-[var(--vz-primary)]"
                          />
                        </div>

                        <input
                          value={v.key}
                          onChange={(e) => patchVar(v.id, { key: e.target.value })}
                          placeholder="KEY"
                          className="h-8 w-full min-w-0 rounded-lg border border-transparent px-2.5 font-mono text-xs font-semibold outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--vz-primary-brand)] focus:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]"
                          style={
                            isSecret
                              ? {
                                  backgroundColor: "var(--vz-warning-bg)",
                                  color: "var(--vz-warning-fg)",
                                }
                              : {
                                  backgroundColor: "var(--vz-primary-soft)",
                                  color: "var(--vz-primary)",
                                }
                          }
                        />

                        <input
                          type={isSecret ? "password" : "text"}
                          value={v.initialValue}
                          onChange={(e) => patchVar(v.id, { initialValue: e.target.value })}
                          placeholder="Shared value"
                          className="h-8 w-full min-w-0 rounded-lg border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-2.5 font-mono text-xs text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--vz-primary-brand)] focus:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]"
                        />

                        <input
                          type={isSecret ? "password" : "text"}
                          value={v.currentValue}
                          onChange={(e) => patchVar(v.id, { currentValue: e.target.value })}
                          placeholder="Local override"
                          className="h-8 w-full min-w-0 rounded-lg border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-2.5 font-mono text-xs text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--vz-primary-brand)] focus:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]"
                        />

                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            aria-label={`Toggle secret for ${v.key}`}
                            aria-pressed={isSecret}
                            title={isSecret ? "Secret (masked) — click to unmark" : "Mark as secret"}
                            onClick={() => patchVar(v.id, { secret: !isSecret })}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors"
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
                            aria-label={`Delete ${v.key}`}
                            title="Delete variable"
                            onClick={() => deleteVar(v)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--vz-text-muted)] transition-colors hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
