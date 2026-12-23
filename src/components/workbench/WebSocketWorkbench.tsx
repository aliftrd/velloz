import { useEffect, useState } from "react";
import { Plug, Send, Unplug } from "lucide-react";
import { connectWs, disconnectWs, listenEvent, sendWs } from "../../lib/tauri";
import { TAURI_EVENTS } from "../../types/velloz";

interface WsMsg {
  connectionId: string;
  kind: string;
  payload: string;
  timestamp: string;
}

export function WebSocketWorkbench() {
  const [connId] = useState(() => `ws-${Date.now()}`);
  const [url, setUrl] = useState("wss://echo.websocket.events");
  const [connected, setConnected] = useState(false);
  const [message, setMessage] = useState('{"ping": true}');
  const [logs, setLogs] = useState<WsMsg[]>([]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenEvent<WsMsg>(TAURI_EVENTS.WS_EVENT, (ev) => {
      if (ev.connectionId !== connId) return;
      if (ev.kind === "open") setConnected(true);
      if (ev.kind === "close") setConnected(false);
      setLogs((prev) => [ev, ...prev]);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
      void disconnectWs(connId);
    };
  }, [connId]);

  return (
    <div className="flex h-full flex-col text-xs">
      <div className="flex items-center gap-2 border-b border-[var(--vz-divider)] p-3">
        <span className="rounded bg-[#5CE1E6] px-2 py-1 font-black text-[#111111]">WS</span>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="flex-1 rounded-md border-2 border-[var(--vz-ink)] bg-[var(--vz-panel)] px-2.5 py-1.5 outline-none"
        />
        {connected ? (
          <button
            type="button"
            onClick={() => void disconnectWs(connId)}
            className="vz-btn flex items-center gap-1 rounded-md bg-[#FB7185] px-3 py-1.5 font-black text-[#111111]"
          >
            <Unplug className="h-3.5 w-3.5" /> Disconnect
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void connectWs(connId, url)}
            className="vz-btn flex items-center gap-1 rounded-md bg-[#6EE7B7] px-3 py-1.5 font-black text-[#111111]"
          >
            <Plug className="h-3.5 w-3.5" /> Connect
          </button>
        )}
      </div>

      <div className="flex gap-2 border-b border-[var(--vz-divider)] p-3">
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Message frame..."
          className="flex-1 rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 font-mono outline-none"
        />
        <button
          type="button"
          disabled={!connected}
          onClick={() => void sendWs(connId, message, false)}
          className="vz-btn flex items-center gap-1 rounded-md bg-[#FDE047] px-3 py-1.5 font-black text-[#111111] disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" /> Send
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 font-mono">
        {logs.length === 0 ? (
          <p className="text-[var(--vz-muted)]">Connect to start streaming WebSocket frames.</p>
        ) : (
          logs.map((l, i) => (
            <div key={i} className="border-b border-[var(--vz-divider)] py-1">
              <span className="mr-2 rounded bg-[#C4B5FD] px-1 text-[10px] font-black uppercase text-[#111111]">
                {l.kind}
              </span>
              <span>{l.payload}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
