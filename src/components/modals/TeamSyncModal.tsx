import { useEffect, useState } from "react";
import { GitBranch, Play, ShieldCheck, Square, Users, X } from "lucide-react";
import {
  exportWorkspaceGitFolder,
  getFirebaseSecurityRules,
  importWorkspaceGitFolder,
  isTauriRuntime,
  startTeamServer,
  stopTeamServer,
  type LocalTeamServerStatus,
} from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function TeamSyncModal() {
  const { teamModalOpen, setTeamModalOpen, activeWorkspaceId, addConsoleLog } =
    useWorkbenchStore();
  const [port, setPort] = useState(3746);
  const [teamStatus, setTeamStatus] = useState<LocalTeamServerStatus | null>(null);
  const [repoRoot, setRepoRoot] = useState("");
  const [rulesJson, setRulesJson] = useState("");

  useEffect(() => {
    if (!teamModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTeamModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [teamModalOpen, setTeamModalOpen]);

  if (!teamModalOpen) return null;

  const toggleTeamServer = async () => {
    if (!isTauriRuntime()) {
      addConsoleLog("info", "Embedded Team Server runs inside the Tauri desktop app.");
      return;
    }
    const next = teamStatus?.running ? await stopTeamServer() : await startTeamServer(port);
    setTeamStatus(next);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Team Sync and Git Folder"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setTeamModalOpen(false);
      }}
    >
      <div className="vz-modal flex w-full max-w-xl flex-col overflow-hidden rounded-[20px]">
        <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              <Users className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">
                Team Sync &amp; Git Folder
              </h2>
              <p className="text-xs text-[var(--vz-text-muted)]">
                Local-first collaboration, sanitized .velloz repo sync, and Firebase rules
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close team sync dialog"
            onClick={() => setTeamModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-6 text-xs">
          <section className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-[13px] font-bold text-[var(--vz-text-primary)]">
                Embedded Team Server
              </h3>
              <span
                className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={
                  teamStatus?.running
                    ? { backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }
                    : { backgroundColor: "var(--vz-surface)", color: "var(--vz-text-muted)" }
                }
              >
                {teamStatus?.running ? "Running" : "Stopped"}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className="h-9 w-24 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none"
              />
              <button
                type="button"
                onClick={toggleTeamServer}
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors ${
                  teamStatus?.running ? "" : "vz-btn-primary"
                }`}
                style={
                  teamStatus?.running
                    ? { backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }
                    : undefined
                }
              >
                {teamStatus?.running ? (
                  <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
                {teamStatus?.running ? "Stop Server" : "Start Embedded Server"}
              </button>
              {teamStatus?.running && (
                <span className="truncate font-mono text-[11px] text-[var(--vz-text-secondary)]">
                  {teamStatus.listenUrl}
                </span>
              )}
            </div>
          </section>

          <section className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
            <h3 className="mb-2.5 flex items-center gap-1.5 text-[13px] font-bold text-[var(--vz-text-primary)]">
              <GitBranch className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
              Git Folder (.velloz) Bidirectional Sync
            </h3>
            <div className="flex gap-2">
              <input
                value={repoRoot}
                onChange={(e) => setRepoRoot(e.target.value)}
                placeholder="/path/to/git/repo"
                className="h-9 flex-1 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
              />
              <button
                type="button"
                onClick={async () => {
                  if (!repoRoot.trim()) return;
                  await exportWorkspaceGitFolder(activeWorkspaceId, repoRoot);
                  addConsoleLog("info", `Exported sanitized .velloz folder to ${repoRoot}`);
                }}
                className="vz-btn-pill h-9 px-3.5 text-xs"
              >
                Export
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!repoRoot.trim()) return;
                  const [c, e] = await importWorkspaceGitFolder(activeWorkspaceId, repoRoot);
                  addConsoleLog("info", `Imported ${c} collections and ${e} environments from .velloz`);
                }}
                className="vz-btn-primary h-9 rounded-full px-3.5 text-xs"
              >
                Import
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-[var(--vz-text-primary)]">
                <ShieldCheck className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                Firebase RTDB Security Rules
              </h3>
              <button
                type="button"
                onClick={async () => setRulesJson(await getFirebaseSecurityRules())}
                className="vz-btn-pill h-8 px-3 text-xs"
              >
                Generate Rules
              </button>
            </div>
            {rulesJson && (
              <pre className="mt-3 max-h-36 overflow-auto rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-3 font-mono text-[11px] text-[var(--vz-text-primary)]">
                {rulesJson}
              </pre>
            )}
          </section>
        </div>

        <div className="flex justify-end border-t border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-6 py-3.5">
          <button
            type="button"
            onClick={() => setTeamModalOpen(false)}
            className="vz-btn-pill h-9 px-4 text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
