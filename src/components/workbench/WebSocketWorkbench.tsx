import { useEffect, useState } from "react";
import { Plug, Send, Unplug } from "lucide-react";
import { connectWs, disconnectWs, listenEvent, sendWs } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { TAURI_EVENTS, type WorkbenchTab } from "../../types/velloz";
import { PingoMascot } from "../shared/PingoMascot";
import { VarInput } from "../shared/VarInput";

interface WsMsg {
  connectionId: string;
  kind: string;
  payload: string;
  timestamp: string;
}

interface WebSocketWorkbenchProps {
  tab?: WorkbenchTab;
}

export function WebSocketWorkbench({ tab }: WebSocketWorkbenchProps) {
  const { responseLayout, setTabConnected, updateTabUrl, addConsoleLog } = useWorkbenchStore();
  const [connId] = useState(() => `ws-${tab?.id ?? Date.now()}`);
  const [url, setUrl] = useState(tab?.url || "wss://echo.websocket.events");
  const [connected, setConnected] = useState(false);
  const [format, setFormat] = useState<"json" | "text" | "binary">("json");
  const [filter, setFilter] = useState<"all" | "received" | "sent">("all");
  const [message, setMessage] = useState('{ "action": "subscribe", "channel": "ticker:BTC-USD" }');
  const [logs, setLogs] = useState<WsMsg[]>([]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenEvent<WsMsg>(TAURI_EVENTS.WS_EVENT, (ev) => {
      if (ev.connectionId !== connId) return;
      if (ev.kind === "open") {
        setConnected(true);
        if (tab) setTabConnected(tab.id, true);
      }
      if (ev.kind === "close") {
        setConnected(false);
        if (tab) setTabConnected(tab.id, false);
      }
      setLogs((prev) => [ev, ...prev]);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
      void disconnectWs(connId);
    };
  }, [connId, tab, setTabConnected]);

  const visibleLogs = logs.filter((l) => filter === "all" || l.kind === filter);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden text-xs">
      <div className="vz-card flex items-center gap-2 rounded-full p-1.5">
        <span
          className="inline-flex h-9 shrink-0 items-center rounded-full px-4 font-mono text-xs font-semibold"
          style={{ backgroundColor: "var(--vz-websocket-bg)", color: "var(--vz-websocket-text)" }}
        >
          WS
        </span>
        <div className="min-w-0 flex-1 px-1">
          <VarInput
            value={url}
            onChange={(val) => {
              setUrl(val);
              if (tab) updateTabUrl(tab.id, val);
            }}
            placeholder="wss://{{ws_host}}/v1/events"
          />
        </div>
        <span
          className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold"
          style={
            connected
              ? { backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }
              : { backgroundColor: "var(--vz-surface-subtle)", color: "var(--vz-text-muted)" }
          }
        >
          {connected ? "Connected" : "Disconnected"}
        </span>
        {connected ? (
          <button
            type="button"
            onClick={() => void disconnectWs(connId)}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-opacity hover:opacity-90"
            style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
          >
            <Unplug className="h-3.5 w-3.5" strokeWidth={1.75} /> Disconnect
          </button>
        ) : (
          <button
            type="button"
            onClick={() =>
              void connectWs(connId, url).catch((e) =>
                addConsoleLog("error", e instanceof Error ? e.message : String(e)),
              )
            }
            className="vz-btn-primary inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-5 text-xs font-semibold"
          >
            <Plug className="h-3.5 w-3.5" strokeWidth={1.75} /> Connect
          </button>
        )}
      </div>

      <div
        className={`grid min-h-0 flex-1 gap-1 overflow-hidden ${
          responseLayout === "right" ? "grid-cols-2" : "grid-rows-[240px_1fr]"
        }`}
      >
        <section className="vz-card flex min-h-0 flex-col gap-2 rounded-[20px] p-2.5">
          <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] pb-2.5">
            <span className="rounded-full bg-[var(--vz-primary-soft)] px-3 py-1 text-xs font-semibold text-[var(--vz-primary)]">
              Message Composer
            </span>
            <PingoMascot
              variant="sending"
              size={32}
              className="rounded-lg border border-[var(--vz-border-card)]"
              label="Pingo sending WebSocket frame"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(["json", "text", "binary"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFormat(f)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold uppercase ${
                    format === f
                      ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                      : "bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)]"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={!connected}
              onClick={() => void sendWs(connId, message, format === "binary")}
              className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" strokeWidth={1.75} /> Send Frame
            </button>
          </div>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="min-h-0 flex-1 resize-none rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 font-mono text-[13px] text-[var(--vz-text-primary)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--vz-primary-brand)] focus:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]"
          />
        </section>

        <section className="vz-card flex min-h-0 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--vz-border-card)] pb-3">
            <h3 className="text-[15px] font-bold text-[var(--vz-text-primary)]">
              Live Bidirectional Message Stream
            </h3>
            <div className="flex items-center gap-1.5">
              {(
                [
                  ["all", "All"],
                  ["received", "Inbound (IN)"],
                  ["sent", "Outbound (OUT)"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFilter(id)}
                  className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                    filter === id
                      ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                      : "bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
            {visibleLogs.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--vz-text-muted)]">
                Connect to start streaming WebSocket frames.
              </p>
            ) : (
              visibleLogs.map((l, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-3 py-2.5"
                >
                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold uppercase"
                    style={
                      l.kind === "received"
                        ? { backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }
                        : l.kind === "sent"
                          ? { backgroundColor: "var(--vz-info-bg)", color: "var(--vz-info-fg)" }
                          : { backgroundColor: "var(--vz-warning-bg)", color: "var(--vz-warning-fg)" }
                    }
                  >
                    {l.kind === "received" ? "IN" : l.kind === "sent" ? "OUT" : l.kind}
                  </span>
                  <code className="flex-1 truncate font-mono text-xs text-[var(--vz-text-primary)]">
                    {l.payload}
                  </code>
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--vz-text-muted)]">
                    {new Date(l.timestamp).toLocaleTimeString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
