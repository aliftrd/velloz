import { useState } from "react";
import { Play, Square } from "lucide-react";
import { isTauriRuntime, startMockServer, stopMockServer } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { MockServerStatus } from "../../types/velloz";

export function MocksPanel() {
  const { collections, activeWorkspaceId, addConsoleLog } = useWorkbenchStore();
  const [collectionId, setCollectionId] = useState(collections[0]?.id ?? "");
  const [port, setPort] = useState(4010);
  const [servers, setServers] = useState<MockServerStatus[]>([]);

  const handleStart = async () => {
    if (!collectionId) return;
    if (!isTauriRuntime()) {
      addConsoleLog("info", "Local Axum Mock Servers run inside the Tauri desktop app.");
      return;
    }
    try {
      const status = await startMockServer({
        id: `mock-${collectionId}`,
        workspaceId: activeWorkspaceId,
        collectionId,
        name: "Local Mock",
        port,
        delayMs: 0,
        autoStart: false,
      });
      setServers((prev) => [status, ...prev.filter((s) => s.config.id !== status.config.id)]);
      addConsoleLog("info", `Mock server running at ${status.baseUrl}`);
    } catch (e) {
      addConsoleLog("error", e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="flex h-full flex-col gap-2.5 p-3 text-xs">
      <h2 className="font-black uppercase tracking-wide">Local Mock Servers</h2>
      <select
        value={collectionId}
        onChange={(e) => setCollectionId(e.target.value)}
        className="rounded border border-[var(--vz-divider)] bg-[var(--vz-panel)] px-2 py-1 font-semibold"
      >
        {collections.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <div className="flex items-center gap-1.5">
        <input
          type="number"
          value={port}
          onChange={(e) => setPort(Number(e.target.value))}
          className="w-24 rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 font-mono"
        />
        <button
          type="button"
          onClick={handleStart}
          className="vz-btn flex flex-1 items-center justify-center gap-1 rounded bg-[#6EE7B7] px-2 py-1 font-black text-[#111111]"
        >
          <Play className="h-3 w-3" /> Start Mock
        </button>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto">
        {servers.map((s) => (
          <div
            key={s.config.id}
            className="flex items-center justify-between rounded border border-[var(--vz-divider)] p-2 font-mono"
          >
            <span className="truncate">{s.baseUrl}</span>
            <button
              type="button"
              onClick={async () => {
                await stopMockServer(s.config.id);
                setServers((prev) => prev.filter((x) => x.config.id !== s.config.id));
              }}
              className="rounded bg-[#FB7185] p-1 text-[#111111]"
            >
              <Square className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
