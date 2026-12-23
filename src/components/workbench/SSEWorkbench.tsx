import { useEffect, useState } from "react";
import { Radio, Square } from "lucide-react";
import { connectSse, disconnectSse, listenEvent } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { TAURI_EVENTS, type WorkbenchTab } from "../../types/velloz";
import { VarInput } from "../shared/VarInput";

interface SsePacket {
  connectionId: string;
  event: string;
  id?: string | null;
  data: string;
  timestamp: string;
}

interface SSEWorkbenchProps {
  tab?: WorkbenchTab;
}

export function SSEWorkbench({ tab }: SSEWorkbenchProps) {
  const { updateTabUrl, addConsoleLog } = useWorkbenchStore();
  const [connId] = useState(() => `sse-${tab?.id ?? Date.now()}`);
  const [url, setUrl] = useState(
    tab?.url || "https://stream.wikimedia.org/v2/stream/recentchange",
  );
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
    <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden text-xs">
      <div className="vz-card flex items-center gap-2 rounded-full p-1.5">
        <span
          className="inline-flex h-9 shrink-0 items-center rounded-full px-4 font-mono text-xs font-semibold"
          style={{ backgroundColor: "var(--vz-sse-bg)", color: "var(--vz-sse-text)" }}
        >
          SSE
        </span>
        <div className="min-w-0 flex-1 px-1">
          <VarInput
            value={url}
            onChange={(val) => {
              setUrl(val);
              if (tab) updateTabUrl(tab.id, val);
            }}
            placeholder="https://{{base_url}}/v1/orders/stream"
          />
        </div>
        <span
          className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold"
          style={
            streaming
              ? { backgroundColor: "var(--vz-sse-bg)", color: "var(--vz-sse-text)" }
              : { backgroundColor: "var(--vz-surface-subtle)", color: "var(--vz-text-muted)" }
          }
        >
          {streaming ? "Listening" : "Idle"}
        </span>
        {streaming ? (
          <button
            type="button"
            onClick={() => void disconnectSse(connId)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
            style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
          >
            <Square className="h-3.5 w-3.5" strokeWidth={1.75} /> Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={() =>
              void connectSse(connId, url).catch((e) =>
                addConsoleLog("error", e instanceof Error ? e.message : String(e)),
              )
            }
            className="vz-btn-primary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-5 text-xs font-semibold"
          >
            <Radio className="h-3.5 w-3.5" strokeWidth={1.75} /> Connect
          </button>
        )}
      </div>

      <section className="vz-card flex min-h-0 flex-1 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5">
        <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] pb-3">
          <h3 className="text-[15px] font-bold text-[var(--vz-text-primary)]">
            Server-Sent Events Stream
          </h3>
          <button
            type="button"
            onClick={() => setEvents([])}
            className="vz-btn-pill h-8 rounded-full px-3 text-xs font-semibold"
          >
            Clear Events
          </button>
        </div>

        <div className="grid grid-cols-[140px_100px_1fr_100px] gap-3 px-3 text-xs font-semibold text-[var(--vz-text-muted)]">
          <span>Event Name</span>
          <span>Event ID</span>
          <span>Data Payload</span>
          <span className="text-right">Timestamp</span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {events.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--vz-text-muted)]">
              Click Connect to subscribe to Server-Sent Events.
            </p>
          ) : (
            events.map((ev, i) => (
              <div
                key={i}
                className="grid grid-cols-[140px_100px_1fr_100px] items-center gap-3 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 font-mono text-xs"
              >
                <span style={{ color: "var(--vz-sse-text)" }} className="truncate font-semibold">
                  {ev.event}
                </span>
                <span className="truncate text-[var(--vz-text-secondary)]">{ev.id ?? "—"}</span>
                <code className="truncate text-[var(--vz-text-primary)]">{ev.data}</code>
                <span className="text-right tabular-nums text-[var(--vz-text-muted)]">
                  {new Date(ev.timestamp).toLocaleTimeString()}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
