import { useEffect, useState } from "react";
import { Check, Copy, Eye, EyeOff, Play, Square } from "lucide-react";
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
import { PingoMascot } from "../shared/PingoMascot";
import { SidebarResizer } from "../shared/SidebarResizer";

interface McpCallLog {
  id: string;
  transport: string;
  method: string;
  toolName?: string | null;
  durationMs: number;
  isError: boolean;
  timestamp?: string;
}

const DEFAULT_TOOLS = [
  "velloz_list_workspaces",
  "velloz_list_collections",
  "velloz_get_collection",
  "velloz_get_request",
  "velloz_list_environments",
  "velloz_send_request",
  "velloz_run_collection",
  "velloz_create_collection",
  "velloz_update_collection",
  "velloz_delete_collection",
  "velloz_create_folder",
  "velloz_upsert_request",
  "velloz_delete_request",
  "velloz_save_environment",
  "velloz_import_openapi",
  "velloz_import_curl",
];

export function McpView() {
  const { sidebarWidth, addConsoleLog } = useWorkbenchStore();
  const [status, setStatus] = useState<McpServerStatus | null>(null);
  const [transport, setTransport] = useState<"HTTP" | "SSE" | "Stdio">("Stdio");
  const [port, setPort] = useState(3745);
  const [readOnly, setReadOnly] = useState(false);
  const [authToken, setAuthToken] = useState("vz_mcp_9f4a82c1e0d7");
  const [showToken, setShowToken] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);
  const [logs, setLogs] = useState<McpCallLog[]>([]);
  const [enabledTools, setEnabledTools] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(DEFAULT_TOOLS.map((t) => [t, true])),
  );

  useEffect(() => {
    void getMcpStatus().then((st) => {
      setStatus(st);
      setPort(st.port || 3745);
      setReadOnly(st.settings.readOnly);
      if (st.settings.authToken) setAuthToken(st.settings.authToken);
    });
    let unlisten: (() => void) | undefined;
    void listenEvent<McpCallLog>(TAURI_EVENTS.MCP_CALL, (log) => {
      setLogs((prev) => [log, ...prev].slice(0, 100));
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  const tools = status?.exposedTools.length ? status.exposedTools : DEFAULT_TOOLS;

  const clientEndpoint =
    transport === "Stdio"
      ? "velloz-mcp"
      : `http://127.0.0.1:${port}${transport === "SSE" ? "/sse" : "/mcp"}`;

  const configSnippet =
    transport === "Stdio"
      ? JSON.stringify(
          {
            velloz: {
              command: "velloz-mcp",
              args: readOnly ? ["--read-only"] : [],
            },
          },
          null,
          2,
        )
      : JSON.stringify(
          {
            velloz: {
              url: clientEndpoint,
              ...(authToken
                ? { headers: { Authorization: `Bearer ${authToken}` } }
                : {}),
            },
          },
          null,
          2,
        );

  const copyConfig = async () => {
    try {
      await navigator.clipboard.writeText(configSnippet);
      setCopiedConfig(true);
      setTimeout(() => setCopiedConfig(false), 1500);
    } catch {
      // clipboard unavailable
    }
  };

  const handleToggleServer = async () => {
    if (!isTauriRuntime()) {
      setStatus((prev) => ({
        running: !prev?.running,
        port,
        httpUrl: `http://127.0.0.1:${port}/mcp`,
        sseUrl: `http://127.0.0.1:${port}/sse`,
        settings: {
          enabled: !prev?.running,
          port,
          readOnly,
          authToken: authToken || null,
          workspaceId: null,
          dynamicCollectionTools: false,
        },
        exposedTools: DEFAULT_TOOLS,
      }));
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
    <main className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden p-1 lg:flex-row lg:gap-0">
      {/* Contextual Sidebar: MCP Tools */}
      <aside
        aria-label="MCP Tools Sidebar"
        style={{ width: `${sidebarWidth}px` }}
        className="vz-card-subtle flex shrink-0 flex-col justify-between gap-2.5 rounded-[20px] p-2.5"
      >
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">
                MCP Tools ({tools.length})
              </h2>
              <span
                className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                style={
                  status?.running
                    ? { backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }
                    : { backgroundColor: "var(--vz-surface)", color: "var(--vz-text-muted)" }
                }
              >
                {status?.running ? "Online" : "Idle"}
              </span>
            </div>
            <div className="inline-flex w-fit items-center gap-2 rounded-full border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 py-1 text-[11px] font-semibold text-[var(--vz-text-secondary)]">
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: status?.running
                    ? "var(--vz-success-fg)"
                    : "var(--vz-text-muted)",
                }}
              />
              <span>{transport} Transport</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void copyConfig()}
            className="vz-btn-pill inline-flex h-9 w-full items-center justify-center gap-2 rounded-full px-3 text-xs font-semibold"
          >
            {copiedConfig ? (
              <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span>{copiedConfig ? "Copied Config" : "Copy Client Config"}</span>
          </button>

          <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden pt-1">
            <span className="shrink-0 px-1 text-[11px] font-semibold text-[var(--vz-text-muted)]">
              Enabled Tools
            </span>
            <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-2">
              {tools.map((t) => (
                <label
                  key={t}
                  className="flex shrink-0 cursor-pointer items-center justify-between gap-2 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 py-2 transition-colors hover:border-[var(--vz-primary-brand)]"
                >
                  <code className="truncate font-mono text-[11px] text-[var(--vz-text-primary)]">
                    {t}
                  </code>
                  <input
                    type="checkbox"
                    checked={enabledTools[t] ?? true}
                    onChange={(e) => setEnabledTools((p) => ({ ...p, [t]: e.target.checked }))}
                    className="h-4 w-4 shrink-0 rounded accent-[var(--vz-primary)]"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-2">
          <PingoMascot
            variant="inspect"
            size={40}
            className="shrink-0 rounded-xl border border-[var(--vz-border-card)]"
            label="Pingo inspecting local MCP bridge"
          />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-semibold text-[var(--vz-text-primary)]">
              Local MCP Bridge
            </span>
            <span className="truncate text-[11px] font-medium text-[var(--vz-text-muted)]">
              {tools.length} tools exposed
            </span>
          </div>
        </div>
      </aside>

      <SidebarResizer ariaLabel="Resize MCP tools sidebar" />

      {/* Split Workspace: Config + Client Snippet */}
      <section className="grid min-h-0 min-w-0 flex-1 grid-cols-1 gap-1 overflow-hidden xl:grid-cols-[1.25fr_1fr]">
        {/* Left: MCP Server Configuration */}
        <article className="vz-card flex min-h-0 flex-col gap-2.5 overflow-y-auto rounded-[20px] p-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2.5 border-b border-[var(--vz-border-card)] pb-2">
            <div className="flex flex-col gap-1">
              <h1 className="text-xl font-bold text-[var(--vz-text-primary)]">
                MCP Server Configuration
              </h1>
              <p className="text-xs text-[var(--vz-text-secondary)]">
                Expose local collections and request runners via Model Context Protocol.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleToggleServer()}
              className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold ${
                status?.running ? "" : "vz-btn-primary"
              }`}
              style={
                status?.running
                  ? { backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }
                  : undefined
              }
            >
              {status?.running ? (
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

          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                  Transport
                </span>
                <div className="inline-flex w-fit items-center gap-1 rounded-full border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-1">
                  {(["HTTP", "SSE", "Stdio"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setTransport(mode)}
                      className={`rounded-full px-4 py-1 text-xs font-semibold transition-colors ${
                        transport === mode
                          ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                          : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--vz-text-secondary)]">Port</span>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value))}
                  className="h-9 w-28 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                  Bearer Token
                </span>
                <div className="flex h-10 items-center gap-2 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3">
                  <input
                    type={showToken ? "text" : "password"}
                    value={authToken}
                    onChange={(e) => setAuthToken(e.target.value)}
                    className="w-full bg-transparent font-mono text-xs text-[var(--vz-text-primary)] outline-none"
                  />
                  <button
                    type="button"
                    aria-label="Toggle token visibility"
                    onClick={() => setShowToken((v) => !v)}
                    className="text-[var(--vz-text-muted)] hover:text-[var(--vz-primary)]"
                  >
                    {showToken ? (
                      <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                    ) : (
                      <Eye className="h-4 w-4" strokeWidth={1.75} />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                  Safety Mode
                </span>
                <label className="flex h-10 cursor-pointer items-center justify-between rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs font-medium text-[var(--vz-text-primary)]">
                  <span>Read-Only Tools</span>
                  <input
                    type="checkbox"
                    checked={readOnly}
                    onChange={(e) => setReadOnly(e.target.checked)}
                    className="h-4 w-4 rounded accent-[var(--vz-primary)]"
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Live mcp:call Activity Feed */}
          <div className="flex flex-1 flex-col gap-2 border-t border-[var(--vz-border-card)] pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                Live mcp:call activity feed
              </span>
              <span
                className="inline-flex items-center gap-1.5 text-xs font-semibold"
                style={{ color: "var(--vz-success-fg)" }}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: "var(--vz-success-fg)" }}
                />
                {status?.running ? "Streaming" : "Waiting"}
              </span>
            </div>

            {logs.length === 0 ? (
              <p className="rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4 text-center text-xs text-[var(--vz-text-muted)]">
                No AI client tool invocations recorded yet.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {logs.map((l) => (
                  <div
                    key={l.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 font-mono text-xs"
                  >
                    <span className="truncate text-[var(--vz-text-primary)]">
                      mcp:call {l.toolName ?? l.method}
                    </span>
                    <span
                      className="shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: l.isError
                          ? "var(--vz-danger-bg)"
                          : "var(--vz-success-bg)",
                        color: l.isError ? "var(--vz-danger-fg)" : "var(--vz-success-fg)",
                      }}
                    >
                      {l.durationMs}ms
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </article>

        {/* Right: Client Configuration */}
        <article className="vz-card flex min-h-0 flex-col justify-between gap-2.5 overflow-y-auto rounded-[20px] p-2.5">
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2.5 border-b border-[var(--vz-border-card)] pb-2">
              <PingoMascot
                variant="mock"
                size={48}
                className="shrink-0 rounded-2xl border border-[var(--vz-border-card)]"
                label="Pingo inspecting local MCP client config"
              />
              <div className="flex min-w-0 flex-col">
                <h2 className="text-base font-bold text-[var(--vz-text-primary)]">
                  Client Configuration
                </h2>
                <span className="text-xs text-[var(--vz-text-muted)]">
                  Connect local IDE &amp; CLI MCP clients
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                Endpoint / Command
              </span>
              <div className="flex h-10 items-center justify-between gap-2 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3">
                <code className="truncate font-mono text-xs text-[var(--vz-primary)]">
                  {clientEndpoint}
                </code>
                <button
                  type="button"
                  aria-label="Copy endpoint command"
                  onClick={() => void copyConfig()}
                  className="text-[var(--vz-text-muted)] hover:text-[var(--vz-primary)]"
                >
                  <Copy className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--vz-text-primary)]">
                  mcp_config.json
                </span>
                <span className="rounded-full bg-[var(--vz-primary-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--vz-primary)]">
                  {transport} Transport
                </span>
              </div>
              <pre className="overflow-x-auto rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-3 font-mono text-xs text-[var(--vz-text-primary)] whitespace-pre-wrap">
                {configSnippet}
              </pre>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void copyConfig()}
            className="vz-btn-primary inline-flex h-10 w-full items-center justify-center gap-2 rounded-full text-xs font-semibold"
          >
            {copiedConfig ? (
              <Check className="h-4 w-4" strokeWidth={1.75} />
            ) : (
              <Copy className="h-4 w-4" strokeWidth={1.75} />
            )}
            <span>{copiedConfig ? "Copied Client Config!" : "Copy Client Config"}</span>
          </button>
        </article>
      </section>
    </main>
  );
}
