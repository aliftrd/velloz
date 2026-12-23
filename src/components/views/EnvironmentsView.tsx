import { useState } from "react";
import {
  Check,
  FileCode,
  Globe,
  GripVertical,
  Layers,
  Lock,
  Plus,
  Share,
  Trash2,
  Unlock,
  Upload,
} from "lucide-react";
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
    updateGlobals,
    setImportModalOpen,
    addConsoleLog,
    requestConfirm,
  } = useWorkbenchStore();

  const [selectedId, setSelectedId] = useState<string>(
    activeEnvironmentId ?? environments[0]?.id ?? "globals",
  );
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [creatingName, setCreatingName] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [exported, setExported] = useState(false);

  const isGlobals = selectedId === "globals";
  const selectedEnv: Environment | null = isGlobals
    ? null
    : (environments.find((e) => e.id === selectedId) ?? environments[0] ?? null);

  const variables: EnvVariable[] = isGlobals ? globals : (selectedEnv?.variables ?? []);
  const isActiveEnv = !isGlobals && selectedEnv?.id === activeEnvironmentId;

  const commitVariables = (nextVars: EnvVariable[]) => {
    if (isGlobals) {
      updateGlobals(nextVars);
    } else if (selectedEnv) {
      updateEnvironment({ ...selectedEnv, variables: nextVars });
    }
  };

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
  };

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden p-1 lg:flex-row lg:gap-0">
      {/* Contextual Sidebar */}
      <aside
        aria-label="Environments Explorer"
        style={{ width: `${sidebarWidth}px` }}
        className="vz-card-subtle flex shrink-0 flex-col justify-between gap-4 rounded-[20px] p-4"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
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
                return (
                  <button
                    key={env.id}
                    type="button"
                    onClick={() => setSelectedId(env.id)}
                    className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-2 text-left text-xs transition-colors ${
                      selected
                        ? "bg-[var(--vz-primary-soft)] font-semibold text-[var(--vz-primary)]"
                        : "font-medium text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-text-primary)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: active
                            ? "var(--vz-success-fg)"
                            : "var(--vz-border-subtle)",
                        }}
                      />
                      <span className="truncate">{env.name}</span>
                    </span>
                    <span className="rounded-full bg-[var(--vz-surface)] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[var(--vz-text-muted)]">
                      {env.variables.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Pingo Local Vault Card */}
        <div className="flex items-center gap-3 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-3">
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
        <header className="vz-card flex flex-wrap items-center justify-between gap-4 rounded-[20px] p-5">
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
            )}
          </div>
        </header>

        <div className="vz-card flex min-h-0 flex-1 flex-col gap-4 overflow-hidden rounded-[20px] p-5">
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
                className="min-h-0 flex-1 resize-none rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4 font-mono text-[13px] text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
              />
            </div>
          ) : (
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--vz-border-card)] text-[var(--vz-text-muted)]">
                    <th className="w-8 px-2 py-3" />
                    <th className="w-16 px-2 py-3 font-semibold">Enabled</th>
                    <th className="min-w-[160px] px-3 py-3 font-semibold">Variable</th>
                    <th className="min-w-[200px] px-3 py-3 font-semibold">Initial Value (Shared)</th>
                    <th className="min-w-[200px] px-3 py-3 font-semibold">Current Value (Local)</th>
                    <th className="w-16 px-2 py-3 text-center font-semibold">Secret</th>
                    <th className="w-16 px-2 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--vz-border-card)]">
                  {variables.map((v) => {
                    const masked = Boolean(v.secret && !revealed[v.id]);
                    return (
                      <tr key={v.id} className="transition-colors hover:bg-[var(--vz-surface-subtle)]">
                        <td className="px-2 py-2.5 text-[var(--vz-text-muted)]">
                          <GripVertical className="h-4 w-4 cursor-grab" strokeWidth={1.75} />
                        </td>
                        <td className="px-2 py-2.5">
                          <input
                            type="checkbox"
                            checked={v.enabled}
                            onChange={(e) => patchVar(v.id, { enabled: e.target.checked })}
                            className="h-4 w-4 rounded accent-[var(--vz-primary)]"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <input
                            value={v.key}
                            onChange={(e) => patchVar(v.id, { key: e.target.value })}
                            className="h-9 w-full rounded-xl border border-transparent px-2.5 font-mono text-xs font-semibold outline-none focus:border-[var(--vz-primary-brand)]"
                            style={
                              v.secret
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
                        </td>
                        <td className="px-3 py-2.5">
                          <input
                            type={masked ? "password" : "text"}
                            value={v.initialValue}
                            onChange={(e) => patchVar(v.id, { initialValue: e.target.value })}
                            className="h-9 w-full rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <input
                            type={masked ? "password" : "text"}
                            value={v.currentValue}
                            onChange={(e) => patchVar(v.id, { currentValue: e.target.value })}
                            className="h-9 w-full rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
                          />
                        </td>
                        <td className="px-2 py-2.5 text-center">
                          <button
                            type="button"
                            aria-label={`Toggle secret for ${v.key}`}
                            onClick={() => {
                              if (!v.secret) patchVar(v.id, { secret: true });
                              else setRevealed((r) => ({ ...r, [v.id]: !r[v.id] }));
                            }}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-xl transition-colors"
                            style={
                              v.secret
                                ? {
                                    backgroundColor: "var(--vz-warning-bg)",
                                    color: "var(--vz-warning-fg)",
                                  }
                                : { color: "var(--vz-text-muted)" }
                            }
                          >
                            {v.secret ? (
                              <Lock className="h-4 w-4" strokeWidth={1.75} />
                            ) : (
                              <Unlock className="h-4 w-4" strokeWidth={1.75} />
                            )}
                          </button>
                        </td>
                        <td className="px-2 py-2.5 text-right">
                          <button
                            type="button"
                            aria-label={`Delete ${v.key}`}
                            onClick={() => deleteVar(v)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--vz-text-muted)] transition-colors hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
