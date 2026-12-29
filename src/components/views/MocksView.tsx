import { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Pause,
  Play,
  Plus,
  RotateCw,
  Server,
  Square,
  Trash2,
} from "lucide-react";
import {
  isTauriRuntime,
  saveMockServer,
  startMockServer,
  stopMockServer,
} from "../../lib/tauri";
import { methodBadgeStyle } from "../../lib/theme";
import { isStandaloneCollection } from "../../store/defaults";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { MockServerStatus } from "../../types/velloz";
import { PingoMascot } from "../shared/PingoMascot";
import { SidebarResizer } from "../shared/SidebarResizer";

export function MocksView() {
  const {
    collections,
    activeWorkspaceId,
    sidebarWidth,
    addConsoleLog,
    requestConfirm,
    mockServers,
    selectedMockId,
    mockHits,
    mockHitsPaused,
    setSelectedMockId,
    upsertMockServer,
    updateMockServerConfig,
    refreshMockServers,
    setMockHitsPaused,
    clearMockHits,
  } = useWorkbenchStore();
  const mockableCollections = collections.filter((c) => !isStandaloneCollection(c));
  const servers = mockServers;
  const selected = servers.find((s) => s.config.id === selectedMockId) ?? servers[0];
  const hits = mockHits;
  const paused = mockHitsPaused;
  const [copiedUrl, setCopiedUrl] = useState(false);

  const handleCopyBaseUrl = () => {
    if (!selected) return;
    void navigator.clipboard?.writeText(selected.baseUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1400);
  };

  useEffect(() => {
    void refreshMockServers();
  }, [activeWorkspaceId, refreshMockServers]);

  const persistConfig = (config: MockServerStatus["config"]) => {
    void saveMockServer(config);
  };

  const updateSelectedConfig = (patch: Partial<MockServerStatus["config"]>) => {
    if (!selected) return;
    updateMockServerConfig(selected.config.id, patch);
    persistConfig({ ...selected.config, ...patch });
  };

  const startSelected = async () => {
    if (!selected) return;
    persistConfig(selected.config);

    if (!isTauriRuntime()) {
      upsertMockServer({ ...selected, running: true });
      addConsoleLog("info", `Mock server preview active at ${selected.baseUrl}.`);
      return;
    }

    try {
      const status = await startMockServer(selected.config);
      upsertMockServer(status);
      addConsoleLog("info", `Mock server running at ${status.baseUrl}`);
    } catch (e) {
      addConsoleLog("error", e instanceof Error ? e.message : String(e));
    }
  };

  const stopSelected = async () => {
    if (!selected) return;
    await stopMockServer(selected.config.id);
    upsertMockServer({ ...selected, running: false });
    addConsoleLog("info", `Stopped mock server "${selected.config.name}".`);
  };

  const handleToggleRun = async () => {
    if (!selected) return;
    if (selected.running) {
      await stopSelected();
      return;
    }
    await startSelected();
  };

  const handleRestart = async () => {
    if (!selected?.running) return;
    await stopMockServer(selected.config.id);
    upsertMockServer({ ...selected, running: false });
    await startSelected();
  };

  const handleAddMock = () => {
    const port = 4000 + servers.length;
    const id = `mock-${Date.now()}`;
    const next: MockServerStatus = {
      config: {
        id,
        workspaceId: activeWorkspaceId,
        collectionId: mockableCollections[0]?.id ?? "",
        name: `Local Mock #${servers.length + 1}`,
        port,
        delayMs: 0,
        autoStart: false,
      },
      running: false,
      baseUrl: `http://127.0.0.1:${port}`,
    };
    upsertMockServer(next);
    setSelectedMockId(id);
    persistConfig(next.config);
  };

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden p-1 lg:flex-row lg:gap-0">
      {/* Contextual Sidebar */}
      <aside
        aria-label="Mock Servers Sidebar"
        style={{ width: `${sidebarWidth}px` }}
        className="vz-card-subtle flex shrink-0 flex-col justify-between gap-2.5 rounded-[20px] p-2.5"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate text-[15px] font-bold text-[var(--vz-text-primary)]">
              Mock Servers
            </h2>
            <button
              type="button"
              onClick={handleAddMock}
              className="vz-btn-primary inline-flex h-7 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>New Mock</span>
            </button>
          </div>

          <div className="flex flex-1 flex-col gap-2 overflow-y-auto pt-1">
            {servers.map((srv) => {
              const active = selected?.config.id === srv.config.id;
              return (
                <button
                  key={srv.config.id}
                  type="button"
                  onClick={() => setSelectedMockId(srv.config.id)}
                  className={`flex flex-col gap-1 rounded-2xl p-3 text-left transition-colors ${
                    active
                      ? "bg-[var(--vz-primary-soft)]"
                      : "border border-[var(--vz-border-card)] bg-[var(--vz-surface)] hover:border-[var(--vz-primary-brand)]"
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`truncate text-xs font-semibold ${
                        active ? "text-[var(--vz-primary)]" : "text-[var(--vz-text-primary)]"
                      }`}
                    >
                      {srv.config.name}
                    </span>
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{
                        backgroundColor: srv.running
                          ? "var(--vz-success-fg)"
                          : "var(--vz-text-muted)",
                      }}
                    />
                  </div>
                  <div className="flex w-full items-center justify-between font-mono text-[11px] text-[var(--vz-text-muted)]">
                    <span>:{srv.config.port}</span>
                    <span>{srv.config.delayMs}ms delay</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-2">
          <PingoMascot
            variant="mock"
            size={40}
            className="shrink-0 rounded-xl border border-[var(--vz-border-card)]"
            label="Pingo hosting local mock server"
          />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-semibold text-[var(--vz-text-primary)]">
              Local Mock Host
            </span>
            <span className="truncate text-[11px] font-medium text-[var(--vz-text-muted)]">
              Offline deterministic stubs
            </span>
          </div>
        </div>
      </aside>

      <SidebarResizer ariaLabel="Resize mock servers sidebar" />

      {/* Main Mock Server Details */}
      {!selected ? (
        <section className="vz-card flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-3 rounded-[20px] p-8 text-center">
          <PingoMascot
            variant="mock"
            size={72}
            className="rounded-2xl border border-[var(--vz-border-card)]"
            label="Pingo waiting to host a mock server"
          />
          <h2 className="text-base font-bold text-[var(--vz-text-primary)]">No mock servers yet</h2>
          <p className="max-w-sm text-xs text-[var(--vz-text-muted)]">
            Spin up a local HTTP mock server backed by your collection&apos;s saved examples.
          </p>
          <button
            type="button"
            onClick={handleAddMock}
            className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            Create Mock Server
          </button>
        </section>
      ) : (
        <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 overflow-hidden">
          <article className="vz-card flex flex-col gap-3 rounded-[20px] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--vz-border-card)] pb-3">
              <div className="flex min-w-0 items-center gap-3">
                <div
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                  style={
                    selected.running
                      ? {
                          backgroundColor: "var(--vz-success-bg)",
                          color: "var(--vz-success-fg)",
                        }
                      : {
                          backgroundColor: "var(--vz-primary-soft)",
                          color: "var(--vz-primary)",
                        }
                  }
                >
                  <Server className="h-4 w-4" strokeWidth={1.75} />
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="truncate text-base font-bold text-[var(--vz-text-primary)]">
                      {selected.config.name}
                    </h1>
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={
                        selected.running
                          ? {
                              backgroundColor: "var(--vz-success-bg)",
                              color: "var(--vz-success-fg)",
                            }
                          : {
                              backgroundColor: "var(--vz-surface-subtle)",
                              color: "var(--vz-text-muted)",
                            }
                      }
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor: selected.running
                            ? "var(--vz-success-fg)"
                            : "var(--vz-text-muted)",
                        }}
                      />
                      {selected.running ? "Running" : "Stopped"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyBaseUrl}
                    title="Copy mock server URL"
                    className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-lg bg-[var(--vz-surface-subtle)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--vz-primary)] transition-colors hover:bg-[var(--vz-primary-soft)]"
                  >
                    <span className="truncate">{selected.baseUrl}</span>
                    {copiedUrl ? (
                      <Check className="h-3 w-3 shrink-0" strokeWidth={2} />
                    ) : (
                      <Copy className="h-3 w-3 shrink-0 opacity-70" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {selected.running && (
                  <button
                    type="button"
                    onClick={() => void handleRestart()}
                    className="vz-btn-pill inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
                  >
                    <RotateCw className="h-3.5 w-3.5" strokeWidth={1.75} /> Restart Server
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleToggleRun()}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold ${
                    selected.running ? "" : "vz-btn-primary"
                  }`}
                  style={
                    selected.running
                      ? { backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }
                      : undefined
                  }
                >
                  {selected.running ? (
                    <>
                      <Square className="h-3.5 w-3.5" strokeWidth={1.75} /> Stop Server
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" strokeWidth={1.75} /> Start Server
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor="mock-target-collection"
                  className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]"
                >
                  Target Collection
                </label>
                <div className="relative">
                  <select
                    id="mock-target-collection"
                    value={selected.config.collectionId}
                    onChange={(e) => updateSelectedConfig({ collectionId: e.target.value })}
                    className="h-9 w-full appearance-none rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] pl-3 pr-8 text-xs font-semibold text-[var(--vz-text-primary)] outline-none transition-colors focus:border-[var(--vz-primary-brand)]"
                  >
                    {mockableCollections.length === 0 && <option value="">No collections</option>}
                    {mockableCollections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--vz-text-muted)]"
                    strokeWidth={2}
                  />
                </div>
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor="mock-port-input"
                  className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]"
                >
                  Port
                </label>
                <div className="flex h-9 items-center rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 focus-within:border-[var(--vz-primary-brand)]">
                  <span className="mr-1 font-mono text-xs text-[var(--vz-text-muted)]">:</span>
                  <input
                    id="mock-port-input"
                    type="number"
                    min={1024}
                    max={65535}
                    value={selected.config.port}
                    onChange={(e) => updateSelectedConfig({ port: Number(e.target.value) })}
                    className="vz-no-spin w-full min-w-0 bg-transparent font-mono text-xs font-semibold tabular-nums text-[var(--vz-text-primary)] outline-none"
                  />
                </div>
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor="mock-latency-range"
                  className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]"
                >
                  Simulated Latency
                </label>
                <div className="flex h-9 items-center gap-2.5 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3">
                  <input
                    id="mock-latency-range"
                    type="range"
                    min={0}
                    max={500}
                    value={selected.config.delayMs}
                    onChange={(e) => updateSelectedConfig({ delayMs: Number(e.target.value) })}
                    className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[var(--vz-primary)]"
                  />
                  <span className="w-11 shrink-0 text-right font-mono text-xs font-semibold tabular-nums text-[var(--vz-primary)]">
                    {selected.config.delayMs}ms
                  </span>
                </div>
              </div>

              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]">
                  Launch Behavior
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={selected.config.autoStart}
                  onClick={() => updateSelectedConfig({ autoStart: !selected.config.autoStart })}
                  className="flex h-9 w-full items-center justify-between rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs font-semibold text-[var(--vz-text-primary)] transition-colors hover:border-[var(--vz-primary-brand)]"
                >
                  <span>Auto-Start</span>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 ${
                      selected.config.autoStart
                        ? "bg-[var(--vz-primary)]"
                        : "bg-[var(--vz-border-subtle)]"
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                        selected.config.autoStart ? "translate-x-[18px]" : "translate-x-[3px]"
                      }`}
                    />
                  </span>
                </button>
              </div>
            </div>
          </article>

          <article className="vz-card flex min-h-0 flex-1 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--vz-border-card)] pb-2">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-[var(--vz-text-primary)]">
                  Live Mock Hit Log
                </h2>
                <span
                  className="h-2 w-2 rounded-full"
                  style={{
                    backgroundColor: selected.running
                      ? "var(--vz-success-fg)"
                      : "var(--vz-text-muted)",
                  }}
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setMockHitsPaused(!paused)}
                  className="vz-btn-pill inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                >
                  <Pause className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{paused ? "Resume" : "Pause"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (hits.length === 0) return;
                    requestConfirm({
                      title: "Clear mock hit log?",
                      message: `Remove all ${hits.length} recorded mock server hits?`,
                      confirmLabel: "Clear Log",
                      onConfirm: () => clearMockHits(),
                    });
                  }}
                  className="vz-btn-pill inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                >
                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Clear Log</span>
                </button>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
              {hits.length === 0 ? (
                <div className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-6 text-center text-xs text-[var(--vz-text-muted)]">
                  No mock hits recorded yet. Start the mock server and send a request to{" "}
                  <code className="font-mono text-[var(--vz-primary)]">{selected.baseUrl}</code>.
                </div>
              ) : (
                hits.map((h, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                        style={methodBadgeStyle(h.method)}
                      >
                        {h.method}
                      </span>
                      <code className="truncate font-mono text-xs text-[var(--vz-text-primary)]">
                        {h.path}
                      </code>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 font-mono text-xs tabular-nums">
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: "var(--vz-success-bg)",
                          color: "var(--vz-success-fg)",
                        }}
                      >
                        {h.status} (Mocked)
                      </span>
                      <span className="text-[var(--vz-text-secondary)]">{h.durationMs}ms</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </article>
        </section>
      )}
    </main>
  );
}
