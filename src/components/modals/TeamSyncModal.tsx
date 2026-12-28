import { useEffect, useState } from "react";
import { GitBranch, Users, X } from "lucide-react";
import {
  exportWorkspaceGitFolder,
  importWorkspaceGitFolder,
} from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function TeamSyncModal() {
  const { teamModalOpen, setTeamModalOpen, activeWorkspaceId, addConsoleLog } =
    useWorkbenchStore();
  const [repoRoot, setRepoRoot] = useState("");

  useEffect(() => {
    if (!teamModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTeamModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [teamModalOpen, setTeamModalOpen]);

  if (!teamModalOpen) return null;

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
                Local-first collaboration and sanitized .velloz repo sync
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
