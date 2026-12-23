import { useEffect, useState } from "react";
import { Check, Eye, EyeOff, Plus, Trash2, X } from "lucide-react";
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
          key: "baseUrl",
          initialValue: "https://api.example.com",
          currentValue: "https://api.example.com",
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

  const removeVarRow = (id: string) => {
    setDraftVars((prev) => prev.filter((v) => v.id !== id));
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
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div className="vz-panel flex max-h-[85vh] w-full max-w-3xl flex-col gap-3 overflow-hidden rounded-md p-4 text-xs">
        <div className="flex items-center justify-between border-b border-[var(--vz-divider)] pb-2">
          <h2 className="text-sm font-black uppercase">Active Environment — Switch &amp; Quick Edit</h2>
          <button type="button" aria-label="Close environment dialog" onClick={() => setEnvModalOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[210px_1fr] gap-3 overflow-hidden">
          {/* Left: Switch / Create Environment */}
          <div className="flex flex-col gap-2 border-r border-[var(--vz-divider)] pr-3">
            <div className="font-black uppercase text-[var(--vz-muted)]">Environments</div>
            <div className="flex-1 space-y-1 overflow-y-auto">
              <button
                type="button"
                onClick={() => setActiveEnvironment(null)}
                className={`w-full rounded border px-2.5 py-1.5 text-left font-bold ${
                  activeEnvironmentId === null
                    ? "border-[var(--vz-ink)] bg-[#5CE1E6] text-[#111111]"
                    : "border-[var(--vz-divider)] hover:border-[var(--vz-ink)]"
                }`}
              >
                No Environment
              </button>
              {environments.map((env) => (
                <button
                  key={env.id}
                  type="button"
                  onClick={() => setActiveEnvironment(env.id)}
                  className={`flex w-full items-center justify-between rounded border px-2.5 py-1.5 text-left font-bold ${
                    activeEnvironmentId === env.id
                      ? "border-[var(--vz-ink)] bg-[#5CE1E6] text-[#111111]"
                      : "border-[var(--vz-divider)] hover:border-[var(--vz-ink)]"
                  }`}
                >
                  <span className="truncate">{env.name}</span>
                  <span className="ml-1 rounded bg-black/10 px-1 text-[10px]">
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
              className="flex gap-1 border-t border-[var(--vz-divider)] pt-2"
            >
              <input
                value={creatingName}
                onChange={(e) => setCreatingName(e.target.value)}
                placeholder="New env name..."
                className="min-w-0 flex-1 rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 outline-none focus:border-[var(--vz-ink)]"
              />
              <button
                type="submit"
                title="Create environment"
                className="vz-btn rounded bg-[#FDE047] px-2 py-1 font-black text-[#111111]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>

          {/* Right: Quick Edit Active Environment */}
          <div className="flex min-h-0 flex-col gap-2 overflow-hidden">
            {!activeEnv ? (
              <div className="flex flex-1 items-center justify-center text-[var(--vz-muted)]">
                Select or create an environment on the left to quick-edit its variables.
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <label className="font-black uppercase text-[var(--vz-muted)]">Name</label>
                  <input
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    className="flex-1 rounded border-2 border-[var(--vz-ink)] bg-[var(--vz-panel)] px-2.5 py-1 font-bold outline-none"
                  />
                  <button
                    type="button"
                    onClick={addVarRow}
                    className="vz-btn flex items-center gap-1 rounded bg-[#FDE047] px-2.5 py-1 font-black text-[#111111]"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Var
                  </button>
                </div>

                <div className="grid grid-cols-[22px_1fr_1fr_1fr_28px_28px] items-center gap-1.5 border-b border-[var(--vz-divider)] pb-1 text-[10px] font-black uppercase text-[var(--vz-muted)]">
                  <span />
                  <span>Variable</span>
                  <span>Initial Value</span>
                  <span>Current Value</span>
                  <span title="Secret">Sec</span>
                  <span />
                </div>

                <div className="flex-1 space-y-1 overflow-y-auto pr-1">
                  {draftVars.map((v) => {
                    const masked = Boolean(v.secret && !revealedIds[v.id]);
                    return (
                      <div
                        key={v.id}
                        className="grid grid-cols-[22px_1fr_1fr_1fr_28px_28px] items-center gap-1.5 border-b border-[var(--vz-divider)] pb-1"
                      >
                        <input
                          type="checkbox"
                          checked={v.enabled}
                          onChange={(e) => patchVarRow(v.id, { enabled: e.target.checked })}
                        />
                        <input
                          value={v.key}
                          onChange={(e) => patchVarRow(v.id, { key: e.target.value })}
                          placeholder="KEY"
                          className="rounded border border-[var(--vz-divider)] bg-transparent px-1.5 py-1 font-mono outline-none focus:border-[var(--vz-ink)]"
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
                          className="rounded border border-[var(--vz-divider)] bg-transparent px-1.5 py-1 font-mono outline-none focus:border-[var(--vz-ink)]"
                        />
                        <input
                          type={masked ? "password" : "text"}
                          value={v.currentValue}
                          onChange={(e) => patchVarRow(v.id, { currentValue: e.target.value })}
                          placeholder="Local override"
                          className="rounded border border-[var(--vz-divider)] bg-transparent px-1.5 py-1 font-mono outline-none focus:border-[var(--vz-ink)]"
                        />
                        <button
                          type="button"
                          title={v.secret ? "Secret variable (click to toggle visibility)" : "Mark as secret"}
                          onClick={() => {
                            if (!v.secret) {
                              patchVarRow(v.id, { secret: true });
                            } else {
                              setRevealedIds((prev) => ({ ...prev, [v.id]: !prev[v.id] }));
                            }
                          }}
                          className={`flex items-center justify-center rounded p-1 ${
                            v.secret ? "bg-[#C4B5FD] text-[#111111]" : "text-[var(--vz-muted)]"
                          }`}
                        >
                          {masked ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${v.key || "variable"}`}
                          onClick={() => removeVarRow(v.id)}
                          className="flex items-center justify-center rounded p-1 text-[var(--vz-muted)] hover:text-[#FB7185]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[var(--vz-divider)] pt-2">
                  <button
                    type="button"
                    onClick={() => setEnvModalOpen(false)}
                    className="vz-btn rounded-md bg-[var(--vz-panel)] px-3 py-1.5 font-bold"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveActive}
                    className="vz-btn flex items-center gap-1.5 rounded-md bg-[#6EE7B7] px-3.5 py-1.5 font-black text-[#111111]"
                  >
                    <Check className="h-3.5 w-3.5" />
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
