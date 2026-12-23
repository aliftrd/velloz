import { useState } from "react";
import { Play, Square, X } from "lucide-react";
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
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div className="vz-panel flex w-full max-w-xl flex-col gap-4 rounded-md p-4 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase">Team Sync, Git Folder &amp; Firebase</h2>
          <button type="button" onClick={() => setTeamModalOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <section className="space-y-2 border-b border-[var(--vz-divider)] pb-3">
          <h3 className="font-black uppercase">Embedded Team Server</h3>
          <div className="flex items-center gap-2">
            <input
              type="number"
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
              className="w-24 rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 font-mono"
            />
            <button
              type="button"
              onClick={toggleTeamServer}
              className={`vz-btn flex items-center gap-1 rounded px-3 py-1 font-black text-[#111111] ${
                teamStatus?.running ? "bg-[#FB7185]" : "bg-[#6EE7B7]"
              }`}
            >
              {teamStatus?.running ? <Square className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {teamStatus?.running ? "Stop" : "Start Embedded Server"}
            </button>
            {teamStatus?.running && <span className="font-mono">{teamStatus.listenUrl}</span>}
          </div>
        </section>

        <section className="space-y-2 border-b border-[var(--vz-divider)] pb-3">
          <h3 className="font-black uppercase">Git Folder (.velloz) Bidirectional Sync</h3>
          <div className="flex gap-2">
            <input
              value={repoRoot}
              onChange={(e) => setRepoRoot(e.target.value)}
              placeholder="/path/to/git/repo"
              className="flex-1 rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 font-mono"
            />
            <button
              type="button"
              onClick={async () => {
                if (!repoRoot.trim()) return;
                await exportWorkspaceGitFolder(activeWorkspaceId, repoRoot);
                addConsoleLog("info", `Exported sanitized .velloz folder to ${repoRoot}`);
              }}
              className="vz-btn rounded bg-[#FDE047] px-2.5 py-1 font-black text-[#111111]"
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
              className="vz-btn rounded bg-[#5CE1E6] px-2.5 py-1 font-black text-[#111111]"
            >
              Import
            </button>
          </div>
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="font-black uppercase">Firebase RTDB Security Rules</h3>
            <button
              type="button"
              onClick={async () => setRulesJson(await getFirebaseSecurityRules())}
              className="rounded border border-[var(--vz-ink)] px-2 py-0.5 font-bold"
            >
              Generate Rules
            </button>
          </div>
          {rulesJson && (
            <pre className="max-h-32 overflow-auto rounded bg-black/5 p-2 font-mono text-[11px]">
              {rulesJson}
            </pre>
          )}
        </section>
      </div>
    </div>
  );
}
