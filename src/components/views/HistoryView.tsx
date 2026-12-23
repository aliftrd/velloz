import { useState } from "react";
import { ExternalLink, Filter, Trash2 } from "lucide-react";
import { beautifyJson } from "../../lib/jsonFormat";
import { methodBadgeStyle } from "../../lib/theme";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { ColoredResponseBody } from "../shared/ColoredResponseBody";
import { PingoMascot } from "../shared/PingoMascot";
import { SidebarResizer } from "../shared/SidebarResizer";

export function HistoryView() {
  const { history, sidebarWidth, clearHistoryList, openNewTab, requestConfirm } = useWorkbenchStore();
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(history[0]?.id ?? null);
  const [snapTab, setSnapTab] = useState<"request" | "response" | "headers" | "timing">("response");

  const q = filter.trim().toLowerCase();
  const filtered = history.filter(
    (h) =>
      !q ||
      h.url.toLowerCase().includes(q) ||
      h.method.toLowerCase().includes(q) ||
      (h.protocol ?? "").toLowerCase().includes(q),
  );

  const selected = filtered.find((h) => h.id === selectedId) ?? filtered[0] ?? null;

  let formattedResp = selected?.responsePreview?.body ?? "";
  try {
    if (formattedResp) formattedResp = beautifyJson(formattedResp);
  } catch {
    // non-JSON
  }

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden p-1 lg:flex-row lg:gap-0">
      {/* Contextual Sidebar */}
      <aside
        aria-label="Request History Explorer"
        style={{ width: `${sidebarWidth}px` }}
        className="vz-card-subtle flex shrink-0 flex-col justify-between gap-2.5 rounded-[20px] p-2.5"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">History</h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  requestConfirm({
                    title: "Clear request history?",
                    message: `This will permanently remove all ${history.length} recorded request snapshots.`,
                    confirmLabel: "Clear History",
                    onConfirm: clearHistoryList,
                  })
                }
                className="inline-flex h-7 items-center gap-1 rounded-xl px-2 text-xs font-semibold text-[var(--vz-text-muted)] transition-colors hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Clear History</span>
              </button>
            )}
          </div>

          <div className="flex h-9 items-center gap-2 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3">
            <Filter className="h-3.5 w-3.5 shrink-0 text-[var(--vz-text-muted)]" strokeWidth={1.75} />
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter Protocol/URL..."
              className="w-full bg-transparent text-xs font-medium text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none"
            />
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pt-1">
            <span className="px-2 text-[11px] font-semibold text-[var(--vz-text-muted)]">Today</span>
            {filtered.length === 0 ? (
              <p className="px-2 py-4 text-xs text-[var(--vz-text-muted)]">
                No request history recorded yet.
              </p>
            ) : (
              filtered.map((item) => {
                const isSelected = selected?.id === item.id;
                const badge =
                  item.protocol === "graphql"
                    ? "GQL"
                    : item.protocol === "websocket"
                      ? "WS"
                      : item.protocol === "sse"
                        ? "SSE"
                        : item.method;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`flex flex-col gap-1 rounded-2xl p-3 text-left transition-colors ${
                      isSelected
                        ? "bg-[var(--vz-primary-soft)]"
                        : "hover:bg-[var(--vz-surface)]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
                        style={methodBadgeStyle(badge)}
                      >
                        {badge}
                      </span>
                      <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                        <span style={{ color: "var(--vz-success-fg)" }}>{item.status}</span>
                        <span className="text-[var(--vz-text-muted)]">{item.durationMs}ms</span>
                      </div>
                    </div>
                    <span
                      className={`w-full truncate font-mono text-xs ${
                        isSelected
                          ? "font-semibold text-[var(--vz-primary)]"
                          : "text-[var(--vz-text-secondary)]"
                      }`}
                    >
                      {item.url}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-2">
          <PingoMascot
            variant="inspect"
            size={40}
            className="shrink-0 rounded-xl border border-[var(--vz-border-card)]"
            label="Pingo inspecting request history"
          />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-semibold text-[var(--vz-text-primary)]">
              Execution Log
            </span>
            <span className="truncate text-[11px] font-medium text-[var(--vz-text-muted)]">
              Local request snapshots
            </span>
          </div>
        </div>
      </aside>

      <SidebarResizer ariaLabel="Resize history sidebar" />

      {/* Main Snapshot Inspector */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 overflow-hidden">
        {!selected ? (
          <div className="vz-card flex flex-1 flex-col items-center justify-center gap-3 rounded-[20px] p-8 text-center">
            <PingoMascot variant="inspect" size={64} />
            <p className="text-sm font-bold text-[var(--vz-text-primary)]">No snapshot selected</p>
            <p className="text-xs text-[var(--vz-text-muted)]">
              Send a request from Collections to capture a replayable snapshot.
            </p>
          </div>
        ) : (
          <>
            <header className="vz-card flex items-center justify-between gap-2.5 rounded-[20px] p-2.5">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="shrink-0 rounded-full px-3 py-1 font-mono text-xs font-semibold"
                    style={methodBadgeStyle(selected.method)}
                  >
                    {selected.method}
                  </span>
                  <h1
                    title={selected.url}
                    className="min-w-0 flex-1 truncate font-mono text-[13px] font-semibold text-[var(--vz-text-primary)]"
                  >
                    {selected.url}
                  </h1>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className="rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold"
                    style={{
                      backgroundColor: "var(--vz-success-bg)",
                      color: "var(--vz-success-fg)",
                    }}
                  >
                    {selected.status} {selected.statusText ?? "OK"}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--vz-text-secondary)]">
                    {selected.durationMs}ms
                  </span>
                  <span className="text-[var(--vz-text-muted)]">
                    {new Date(selected.timestamp).toLocaleString()}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  openNewTab("http", selected.request.name || selected.url, selected.request)
                }
                className="vz-btn-primary inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-xs font-semibold"
              >
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Open in Workbench Tab</span>
              </button>
            </header>

            <div className="vz-card flex min-h-0 flex-1 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5">
              <div className="vz-no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-[var(--vz-border-card)] pb-2">
                {(
                  [
                    ["request", "Request Snapshot"],
                    ["response", "Response Preview"],
                    ["headers", "Headers"],
                    ["timing", "Timing"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSnapTab(id)}
                    className={`shrink-0 rounded-full px-3.5 py-1 text-xs font-semibold transition-colors ${
                      snapTab === id
                        ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                        : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="min-h-0 flex-1 overflow-auto">
                {snapTab === "response" && (
                  <div className="h-full overflow-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2.5">
                    {formattedResp ? (
                      <ColoredResponseBody
                        content={formattedResp}
                        contentType={selected.responsePreview?.contentType}
                      />
                    ) : (
                      <p className="font-mono text-xs text-[var(--vz-text-muted)]">
                        No response body captured for this entry.
                      </p>
                    )}
                  </div>
                )}

                {snapTab === "request" && (
                  <div className="h-full overflow-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2.5">
                    <ColoredResponseBody
                      content={JSON.stringify(selected.request, null, 2)}
                      contentType="application/json"
                    />
                  </div>
                )}

                {snapTab === "headers" && (
                  <div className="flex flex-col gap-2">
                    {(selected.responsePreview?.headers ?? []).map((h) => (
                      <div
                        key={h.id}
                        className="grid grid-cols-[180px_1fr] gap-3 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 font-mono text-xs"
                      >
                        <span className="font-semibold text-[var(--vz-text-secondary)]">{h.key}</span>
                        <span className="text-[var(--vz-text-primary)]">{h.value}</span>
                      </div>
                    ))}
                  </div>
                )}

                {snapTab === "timing" && (
                  <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                    {[
                      { label: "DNS Lookup", val: `${selected.responsePreview?.timing.dnsMs ?? 0} ms` },
                      { label: "TCP Handshake", val: `${selected.responsePreview?.timing.tcpMs ?? 0} ms` },
                      { label: "TLS Negotiation", val: `${selected.responsePreview?.timing.tlsMs ?? 0} ms` },
                      {
                        label: "TTFB",
                        val: `${selected.responsePreview?.timing.ttfbMs ?? selected.durationMs} ms`,
                        accent: true,
                      },
                    ].map((card) => (
                      <div
                        key={card.label}
                        className="flex flex-col gap-1 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3"
                      >
                        <span className="text-xs font-semibold text-[var(--vz-text-muted)]">
                          {card.label}
                        </span>
                        <span
                          className="font-mono text-base font-bold tabular-nums"
                          style={{
                            color: card.accent ? "var(--vz-success-fg)" : "var(--vz-text-primary)",
                          }}
                        >
                          {card.val}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
