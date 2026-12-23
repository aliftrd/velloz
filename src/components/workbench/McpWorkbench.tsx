import { useEffect, useState } from "react";
import { Play, Square } from "lucide-react";
import {
  getMcpStatus,
  isTauriRuntime,
  listenEvent,
  startMcpServer,
  stopMcpServer,
  type McpServerStatus,
} from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { TAURI_EVENTS } from "../../types/velloz";

interface McpCallLog {
  id: string;
  transport: string;
  method: string;
  toolName?: string | null;
  durationMs: number;
  isError: boolean;
}

export function McpWorkbench() {
  const { addConsoleLog } = useWorkbenchStore();
  const [status, setStatus] = useState<McpServerStatus | null>(null);
  const [port, setPort] = useState(3745);
  const [readOnly, setReadOnly] = useState(false);
  const [authToken, setAuthToken] = useState("");
  const [logs, setLogs] = useState<McpCallLog[]>([]);

  useEffect(() => {
    void getMcpStatus().then((st) => {
      setStatus(st);
      setPort(st.port || 3745);
      setReadOnly(st.settings.readOnly);
      setAuthToken(st.settings.authToken ?? "");
    });
    let unlisten: (() => void) | undefined;
    void listenEvent<McpCallLog>(TAURI_EVENTS.MCP_CALL, (log) => {
      setLogs((prev) => [log, ...prev].slice(0, 100));
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  const handleToggle = async () => {
    if (!isTauriRuntime()) {
      addConsoleLog("info", "Embedded MCP Server runs inside the Tauri desktop app.");
      return;
    }
    try {
      const next = status?.running
        ? await stopMcpServer()
        : await startMcpServer({
            enabled: true,
            port,
            readOnly,
            authToken: authToken || null,
            workspaceId: null,
            dynamicCollectionTools: false,
          });
      setStatus(next);
    } catch (e) {
      addConsoleLog("error", e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--vz-divider)] pb-3">
        <div>
          <h2 className="text-sm font-black uppercase">Embedded MCP Server</h2>
          <p className="font-mono text-[var(--vz-muted)]">
            {status?.running ? `Running at ${status.httpUrl}` : "Stopped"}
          </p>
        </div>
        <button
          type="button"
          onClick={handleToggle}
          className={`vz-btn flex items-center gap-1.5 rounded-md px-3.5 py-1.5 font-black text-[#111111] ${
            status?.running ? "bg-[#FB7185]" : "bg-[#6EE7B7]"
          }`}
        >
          {status?.running ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
          {status?.running ? "Stop Server" : "Start MCP Server"}
        </button>
      </div>

      <div className="grid max-w-xl grid-cols-3 gap-2">
        <label className="flex flex-col gap-1 font-bold">
          Port
          <input
            type="number"
            value={port}
            onChange={(e) => setPort(Number(e.target.value))}
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 font-mono"
          />
        </label>
        <label className="col-span-2 flex flex-col gap-1 font-bold">
          Bearer Auth Token (optional)
          <input
            value={authToken}
            onChange={(e) => setAuthToken(e.target.value)}
            placeholder="Leave empty for local unauthenticated access"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 font-mono"
          />
        </label>
        <label className="col-span-3 flex items-center gap-2 font-bold">
          <input
            type="checkbox"
            checked={readOnly}
            onChange={(e) => setReadOnly(e.target.checked)}
          />
          Read-Only Mode (block write/mutation MCP tools)
        </label>
      </div>

      <div>
        <h3 className="mb-1.5 font-black uppercase">
          Exposed Tools ({status?.exposedTools.length ?? 16})
        </h3>
        <div className="flex flex-wrap gap-1">
          {(status?.exposedTools ?? []).map((t) => (
            <span key={t} className="rounded bg-[#C4B5FD]/50 px-1.5 py-0.5 font-mono text-[11px]">
              {t}
            </span>
          ))}
        </div>
      </div>

      <div className="flex-1">
        <h3 className="mb-1.5 font-black uppercase">Live MCP Traffic ({logs.length})</h3>
        {logs.length === 0 ? (
          <p className="text-[var(--vz-muted)]">No AI client MCP tool invocations yet.</p>
        ) : (
          logs.map((l) => (
            <div key={l.id} className="border-b border-[var(--vz-divider)] py-1 font-mono">
              [{l.transport}] {l.method} {l.toolName ?? ""} · {l.durationMs}ms
            </div>
          ))
        )}
      </div>
    </div>
  );
}
