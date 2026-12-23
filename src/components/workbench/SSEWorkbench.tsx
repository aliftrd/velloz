import { useEffect, useState } from "react";
import { Radio, Square } from "lucide-react";
import { connectSse, disconnectSse, listenEvent } from "../../lib/tauri";
import { TAURI_EVENTS } from "../../types/velloz";

interface SsePacket {
  connectionId: string;
  event: string;
  id?: string | null;
  data: string;
  timestamp: string;
}

export function SSEWorkbench() {
  const [connId] = useState(() => `sse-${Date.now()}`);
  const [url, setUrl] = useState("https://stream.wikimedia.org/v2/stream/recentchange");
  const [streaming, setStreaming] = useState(false);
  const [events, setEvents] = useState<SsePacket[]>([]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenEvent<SsePacket>(TAURI_EVENTS.SSE_EVENT, (pkt) => {
      if (pkt.connectionId !== connId) return;
      if (pkt.event === "open") setStreaming(true);
      if (pkt.event === "close") setStreaming(false);
      setEvents((prev) => [pkt, ...prev].slice(0, 200));
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
      void disconnectSse(connId);
    };
  }, [connId]);

  return (
    <div className="flex h-full flex-col text-xs">
      <div className="flex items-center gap-2 border-b border-[var(--vz-divider)] p-3">
        <span className="rounded bg-[#FDE047] px-2 py-1 font-black text-[#111111]">SSE</span>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="flex-1 rounded-md border-2 border-[var(--vz-ink)] bg-[var(--vz-panel)] px-2.5 py-1.5 outline-none"
        />
        {streaming ? (
          <button
            type="button"
            onClick={() => void disconnectSse(connId)}
            className="vz-btn flex items-center gap-1 rounded-md bg-[#FB7185] px-3 py-1.5 font-black text-[#111111]"
          >
            <Square className="h-3.5 w-3.5" /> Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void connectSse(connId, url)}
            className="vz-btn flex items-center gap-1 rounded-md bg-[#6EE7B7] px-3 py-1.5 font-black text-[#111111]"
          >
            <Radio className="h-3.5 w-3.5" /> Stream
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 font-mono">
        {events.length === 0 ? (
          <p className="text-[var(--vz-muted)]">Click Stream to subscribe to Server-Sent Events.</p>
        ) : (
          events.map((ev, i) => (
            <div key={i} className="border-b border-[var(--vz-divider)] py-1">
              <span className="mr-2 rounded bg-[#5CE1E6] px-1 text-[10px] font-black uppercase text-[#111111]">
                {ev.event}
              </span>
              {ev.id && <span className="mr-2 text-[var(--vz-muted)]">#{ev.id}</span>}
              <span className="break-all">{ev.data}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
