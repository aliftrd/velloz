import { useEffect, useRef, useState } from "react";
import { AlignLeft, ChevronDown, Code2, FileText, Save, Send, Wand2 } from "lucide-react";
import { beautifyJson, minifyJson } from "../../lib/jsonFormat";
import { isTauriRuntime, sendHttpRequest } from "../../lib/tauri";
import { methodBadgeStyle } from "../../lib/theme";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type {
  AuthConfig,
  BodyConfig,
  HttpMethod,
  HttpResponse,
  KeyValue,
  RequestItem,
  WorkbenchTab,
} from "../../types/velloz";
import { KeyValueTable } from "../shared/KeyValueTable";
import { CodeEditor } from "../shared/CodeEditor";
import { MarkdownPreview } from "../shared/MarkdownPreview";
import { VarInput } from "../shared/VarInput";
import { AuthTab } from "./AuthTab";
import { RequestSettingsTab } from "./RequestSettingsTab";
import { ResponsePane } from "./ResponsePane";

type RequestSection =
  | "docs"
  | "params"
  | "authorization"
  | "headers"
  | "body"
  | "scripts"
  | "settings";

const VZ_PRE_SNIPPETS = [
  {
    label: "Set Env Var",
    code: "vz.environment.set('timestamp', String(Date.now()));",
  },
  {
    label: "Set Global Var",
    code: "vz.globals.set('trace_id', 'vz-' + Date.now());",
  },
  {
    label: "Log Debug",
    code: "console.log('Sending request...');",
  },
];

const VZ_POST_SNIPPETS = [
  {
    label: "Status is 200",
    code: "vz.test('Status code is 200', () => {\n  vz.expect(vz.response.code).to.eql(200);\n});",
  },
  {
    label: "Response < 2s",
    code: "vz.test('Response time is under 2000ms', () => {\n  vz.expect(vz.response.responseTime).to.be.below(2000);\n});",
  },
  {
    label: "JSON Property",
    code: "vz.test('Response has data', () => {\n  const body = vz.response.json();\n  vz.expect(body).to.have.property('data');\n});",
  },
  {
    label: "Extract Token",
    code: "const body = vz.response.json();\nvz.environment.set('auth_token', body.token ?? '');",
  },
  {
    label: "Log Response",
    code: "console.log(vz.response.json());",
  },
];

const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

interface HttpWorkbenchProps {
  tab: WorkbenchTab;
}

function resolveVars(input: string, envVars: Record<string, string>): string {
  return input.replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (match, key: string) =>
    key in envVars ? envVars[key] : match,
  );
}

export function HttpWorkbench({ tab }: HttpWorkbenchProps) {
  const {
    activeWorkspaceId,
    activeTabId,
    responseLayout,
    defaults,
    responsesByTab,
    sendTriggerCount,
    updateTabMethod,
    updateTabUrl,
    updateTabRequest,
    saveTabToCollection,
    setTabResponse,
    applyScriptVariableUpdates,
    getActiveEnvMap,
    addHistoryEntry,
    setCodeGenModalOpen,
    setCookiesModalOpen,
    setSettingsModalOpen,
    addConsoleLog,
  } = useWorkbenchStore();

  const [section, setSection] = useState<RequestSection>("body");
  const [docsMode, setDocsMode] = useState<"edit" | "split" | "preview">("split");
  const [scriptPhase, setScriptPhase] = useState<"pre" | "post">("post");
  const [reqPaneHeight, setReqPaneHeight] = useState<number>(300);
  const draggingRowRef = useRef(false);
  const topPaneRef = useRef<HTMLElement>(null);
  const lastSendTriggerRef = useRef(sendTriggerCount);
  const [sending, setSending] = useState(false);

  const req: RequestItem = tab.request ?? {
    id: tab.id,
    name: tab.title,
    protocol: "http",
    method: tab.method ?? "GET",
    url: tab.url ?? "",
    params: [],
    headers: [],
    auth: { type: "inherit" },
    body: { mode: "none" },
    preRequestScript: "",
    testScript: "",
  };

  const response = responsesByTab[tab.id] ?? null;
  const bodyMode = req.body.mode;
  const rawLang = req.body.mode === "raw" ? req.body.language : "json";
  const rawBody = req.body.mode === "raw" ? req.body.content : "";
  const urlEncoded: KeyValue[] = req.body.mode === "urlencoded" ? req.body.entries : [];
  const formData: KeyValue[] = req.body.mode === "formdata" ? req.body.entries : [];

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!draggingRowRef.current || !topPaneRef.current) return;
      const rect = topPaneRef.current.getBoundingClientRect();
      setReqPaneHeight(Math.min(560, Math.max(170, Math.round(e.clientY - rect.top))));
    };
    const onUp = () => {
      draggingRowRef.current = false;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const setBodyConfig = (body: BodyConfig) => {
    updateTabRequest(tab.id, { body });
  };

  const handleBeautify = () => {
    try {
      const formatted = beautifyJson(rawBody);
      setBodyConfig({ mode: "raw", language: rawLang, content: formatted });
    } catch (e) {
      addConsoleLog("warn", `JSON Beautify skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleMinify = () => {
    try {
      const mini = minifyJson(rawBody);
      setBodyConfig({ mode: "raw", language: rawLang, content: mini });
    } catch (e) {
      addConsoleLog("warn", `JSON Minify skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleSend = async () => {
    if (sending) return;
    setSending(true);
    const envVars = getActiveEnvMap();
    let resolvedUrl = resolveVars(req.url.trim(), envVars);
    if (resolvedUrl && !resolvedUrl.includes("://")) {
      resolvedUrl = `https://${resolvedUrl}`;
    }

    addConsoleLog("network", `${req.method} ${resolvedUrl}`);

    try {
      let res: HttpResponse;
      if (isTauriRuntime()) {
        res = await sendHttpRequest(activeWorkspaceId, req, envVars, {
          timeoutMs: defaults.timeoutMs,
          verifySsl: defaults.verifySsl,
          followRedirects: defaults.followRedirects,
          proxyUrl: defaults.proxyUrl.trim() || null,
        });
      } else {
        // Browser fallback: properly apply query params, custom headers, auth, and body
        const parsedUrl = new URL(resolvedUrl);
        for (const p of req.params) {
          if (p.enabled && p.key.trim()) {
            parsedUrl.searchParams.set(resolveVars(p.key, envVars), resolveVars(p.value, envVars));
          }
        }
        const hdrs: Record<string, string> = {};
        for (const h of req.headers) {
          if (h.enabled && h.key.trim()) {
            hdrs[resolveVars(h.key, envVars)] = resolveVars(h.value, envVars);
          }
        }
        if (req.auth?.type === "bearer" && req.auth.token) {
          hdrs.Authorization = `Bearer ${resolveVars(req.auth.token, envVars)}`;
        } else if (req.auth?.type === "basic" && (req.auth.username || req.auth.password)) {
          hdrs.Authorization = `Basic ${btoa(
            `${resolveVars(req.auth.username, envVars)}:${resolveVars(req.auth.password, envVars)}`,
          )}`;
        } else if (req.auth?.type === "apikey" && req.auth.key) {
          const k = resolveVars(req.auth.key, envVars);
          const v = resolveVars(req.auth.value, envVars);
          if (req.auth.in === "query") parsedUrl.searchParams.set(k, v);
          else hdrs[k] = v;
        }

        let bodyPayload: BodyInit | undefined;
        if (req.method !== "GET" && req.method !== "HEAD") {
          if (req.body.mode === "raw") {
            bodyPayload = resolveVars(req.body.content, envVars);
            if (!Object.keys(hdrs).some((k) => k.toLowerCase() === "content-type")) {
              hdrs["Content-Type"] =
                req.body.language === "json" ? "application/json" : "text/plain";
            }
          } else if (req.body.mode === "urlencoded") {
            const sp = new URLSearchParams();
            for (const kv of req.body.entries) {
              if (kv.enabled && kv.key) {
                sp.append(resolveVars(kv.key, envVars), resolveVars(kv.value, envVars));
              }
            }
            bodyPayload = sp;
          }
        }

        const started = performance.now();
        const fetchRes = await fetch(parsedUrl.toString(), {
          method: req.method,
          headers: hdrs,
          body: bodyPayload,
        });
        const text = await fetchRes.text();
        const totalMs = Math.max(1, Math.round(performance.now() - started));
        res = {
          status: fetchRes.status,
          statusText: fetchRes.statusText || (fetchRes.ok ? "OK" : "Error"),
          headers: Array.from(fetchRes.headers.entries()).map(([key, value], idx) => ({
            id: `rh-${idx}`,
            key,
            value,
            enabled: true,
          })),
          body: text,
          isBinary: false,
          sizeBytes: new Blob([text]).size,
          timing: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: totalMs, downloadMs: 0, totalMs },
          tests: [],
          consoleLogs: [],
          resolvedUrl: parsedUrl.toString(),
          resolvedMethod: req.method,
          contentType: fetchRes.headers.get("content-type") ?? "",
        };
      }

      setTabResponse(tab.id, res);
      applyScriptVariableUpdates(res.envUpdates, res.globalUpdates);
      if (res.consoleLogs && res.consoleLogs.length > 0) {
        for (const entry of res.consoleLogs) {
          if (entry.startsWith("[error] ") || entry.startsWith("[script error]")) {
            addConsoleLog("error", entry.replace(/^\[error\]\s*/, ""));
          } else if (entry.startsWith("[warn] ")) {
            addConsoleLog("warn", entry.replace(/^\[warn\]\s*/, ""));
          } else {
            addConsoleLog("info", entry);
          }
        }
      }
      addHistoryEntry({
        id: `hist-${Date.now()}`,
        workspaceId: activeWorkspaceId,
        method: req.method,
        protocol: "http",
        url: res.resolvedUrl ?? resolvedUrl,
        status: res.status,
        statusText: res.statusText,
        durationMs: res.timing.totalMs,
        sizeBytes: res.sizeBytes,
        timestamp: new Date().toISOString(),
        request: req,
        responsePreview: res,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      addConsoleLog("error", message);
      setTabResponse(tab.id, {
        status: 0,
        statusText: "Error",
        headers: [],
        body: "",
        isBinary: false,
        sizeBytes: 0,
        timing: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: 0, downloadMs: 0, totalMs: 0 },
        tests: [],
        consoleLogs: [],
        resolvedUrl,
        resolvedMethod: req.method,
        error: message,
      });
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (sendTriggerCount !== lastSendTriggerRef.current) {
      lastSendTriggerRef.current = sendTriggerCount;
      if (activeTabId === tab.id) {
        void handleSend();
      }
    }
  });

  const isRight = responseLayout === "right";

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
      {/* URL Bar Card */}
      <div className="vz-card flex items-center gap-2 rounded-full p-1.5">
        <div className="relative shrink-0">
          <select
            aria-label="HTTP method"
            value={req.method}
            onChange={(e) => updateTabMethod(tab.id, e.target.value as HttpMethod)}
            style={methodBadgeStyle(req.method)}
            className="h-9 cursor-pointer appearance-none rounded-full border-0 pl-4 pr-8 font-mono text-xs font-semibold outline-none transition-opacity hover:opacity-90"
          >
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden="true"
            className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-80"
            style={{ color: methodBadgeStyle(req.method).color }}
            strokeWidth={2}
          />
        </div>

        <div className="flex min-w-0 flex-1 items-center px-1">
          <VarInput
            ariaLabel="Request URL"
            value={req.url}
            onChange={(val) => updateTabUrl(tab.id, val)}
            placeholder="https://{{base_url}}/api/v1/users"
          />
        </div>

        <button
          type="button"
          title="Save Request (⌘S)"
          aria-label="Save request"
          onClick={() => saveTabToCollection(tab.id)}
          className="vz-btn-pill inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
        >
          <Save className="h-4 w-4" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          title="Code Snippet Generator"
          aria-label="Generate code snippet"
          onClick={() => setCodeGenModalOpen(true)}
          className="vz-btn-pill inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
        >
          <Code2 className="h-4 w-4" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          disabled={sending}
          onClick={() => void handleSend()}
          className="vz-btn-primary inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-60"
        >
          <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>{sending ? "Sending..." : "Send"}</span>
          <span className="font-mono text-[11px] opacity-80">⌘↵</span>
        </button>
      </div>

      {/* Resizable Split Request & Response Panes */}
      <div
        className={`flex min-h-0 flex-1 ${
          isRight ? "flex-row gap-1" : "flex-col gap-0"
        } overflow-hidden`}
      >
        {/* Request Builder Card */}
        <section
          ref={topPaneRef}
          aria-label="REST Request Builder"
          style={isRight ? undefined : { height: `${reqPaneHeight}px` }}
          className={`vz-card flex min-h-0 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5 ${
            isRight ? "min-w-0 flex-1" : "max-h-[65%] shrink-0"
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--vz-border-card)] pb-2">
            <div
              role="tablist"
              aria-label="Request configuration sections"
              className="vz-no-scrollbar flex items-center gap-1 overflow-x-auto"
            >
              {(
                [
                  { id: "docs", label: "Docs" },
                  { id: "params", label: "Params", count: req.params.length },
                  {
                    id: "authorization",
                    label: "Authorization",
                    dot: Boolean(req.auth && req.auth.type !== "inherit" && req.auth.type !== "none"),
                  },
                  { id: "headers", label: "Headers", count: req.headers.length },
                  { id: "body", label: "Body", dot: req.body.mode !== "none" },
                  {
                    id: "scripts",
                    label: "Scripts",
                    dot: Boolean(req.preRequestScript.trim() || req.testScript.trim()),
                  },
                  { id: "settings", label: "Settings" },
                ] as { id: RequestSection; label: string; count?: number; dot?: boolean }[]
              ).map((item) => {
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSection(item.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                      active
                        ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                        : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
                    }`}
                  >
                    {item.id === "docs" && (
                      <AlignLeft className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    )}
                    <span>{item.label}</span>
                    {typeof item.count === "number" && item.count > 0 && (
                      <span className="font-mono text-[11px] font-medium opacity-75">
                        {item.count}
                      </span>
                    )}
                    {item.dot && (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setCookiesModalOpen(true)}
              className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-[var(--vz-primary)] transition-colors hover:bg-[var(--vz-primary-soft)]"
            >
              Cookies
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {section === "docs" && (
              <div className="flex h-full flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 rounded-full border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-0.5">
                    {(
                      [
                        ["edit", "Edit"],
                        ["split", "Split"],
                        ["preview", "Preview"],
                      ] as const
                    ).map(([m, label]) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setDocsMode(m)}
                        className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                          docsMode === m
                            ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                            : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const paramRows = req.params.length
                        ? req.params
                            .map((p) => `| \`${p.key}\` | \`${p.value}\` | Query parameter |`)
                            .join("\n")
                        : "| `limit` | `20` | Page size |";
                      const template = [
                        `# ${req.method} ${req.name}`,
                        "",
                        `Endpoint: \`${req.url}\``,
                        "",
                        "## Parameters",
                        "",
                        "| Name | Example | Description |",
                        "| --- | --- | --- |",
                        paramRows,
                        "",
                        "## Notes",
                        "",
                        "- Document authentication requirements and expected status codes here.",
                      ].join("\n");
                      updateTabRequest(tab.id, { description: template });
                    }}
                    className="vz-btn-pill inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold"
                  >
                    <FileText className="h-3 w-3" strokeWidth={1.75} />
                    Insert MD Template
                  </button>
                </div>

                <div
                  className={`grid min-h-0 flex-1 gap-3 ${
                    docsMode === "split" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"
                  }`}
                >
                  {docsMode !== "preview" && (
                    <textarea
                      aria-label="Request Markdown documentation"
                      value={req.description ?? ""}
                      onChange={(e) => updateTabRequest(tab.id, { description: e.target.value })}
                      placeholder="# Endpoint Docs\n\nWrite **Markdown** documentation for this request..."
                      className="min-h-32 w-full resize-none rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3.5 font-mono text-xs leading-relaxed text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
                    />
                  )}
                  {docsMode !== "edit" && (
                    <div className="min-h-32 overflow-y-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
                      <MarkdownPreview source={req.description ?? ""} />
                    </div>
                  )}
                </div>
              </div>
            )}
            {section === "params" && (
              <KeyValueTable
                rows={req.params}
                onChange={(params) => updateTabRequest(tab.id, { params })}
                keyPlaceholder="Param"
              />
            )}
            {section === "headers" && (
              <KeyValueTable
                rows={req.headers}
                onChange={(headers) => updateTabRequest(tab.id, { headers })}
                keyPlaceholder="Header"
                enableHeaderTemplates
              />
            )}
            {section === "authorization" && (
              <AuthTab
                auth={req.auth ?? { type: "inherit" }}
                onChange={(auth: AuthConfig) => updateTabRequest(tab.id, { auth })}
              />
            )}
            {section === "body" && (
              <div className="flex h-full flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        ["none", "none"],
                        ["formdata", "form-data"],
                        ["urlencoded", "urlencoded"],
                        ["raw", "raw"],
                        ["binary", "binary"],
                      ] as const
                    ).map(([m, label]) => {
                      const selected = bodyMode === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            if (m === "none") setBodyConfig({ mode: "none" });
                            else if (m === "raw")
                              setBodyConfig({
                                mode: "raw",
                                language: rawLang || "json",
                                content: rawBody,
                              });
                            else if (m === "urlencoded")
                              setBodyConfig({ mode: "urlencoded", entries: urlEncoded });
                            else if (m === "binary")
                              setBodyConfig({
                                mode: "binary",
                                filePath: req.body.mode === "binary" ? req.body.filePath : "",
                              });
                            else setBodyConfig({ mode: "formdata", entries: formData });
                          }}
                          className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                            selected
                              ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                              : "bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                    {bodyMode === "raw" && (
                      <div className="relative shrink-0">
                        <select
                          aria-label="Raw body language"
                          value={rawLang}
                          onChange={(e) =>
                            setBodyConfig({ mode: "raw", language: e.target.value, content: rawBody })
                          }
                          className="cursor-pointer appearance-none rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] pl-3 pr-7 py-1 font-mono text-[11px] font-semibold text-[var(--vz-text-primary)] outline-none"
                        >
                          <option value="json">JSON</option>
                          <option value="text">Text</option>
                          <option value="xml">XML</option>
                          <option value="html">HTML</option>
                          <option value="javascript">JavaScript</option>
                        </select>
                        <ChevronDown
                          aria-hidden="true"
                          className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--vz-text-muted)]"
                          strokeWidth={2}
                        />
                      </div>
                    )}
                  </div>

                  {bodyMode === "raw" && rawLang === "json" && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleBeautify}
                        className="vz-btn-pill inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold"
                      >
                        <Wand2 className="h-3 w-3" strokeWidth={1.75} /> Beautify
                      </button>
                      <button
                        type="button"
                        onClick={handleMinify}
                        className="vz-btn-pill inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold"
                      >
                        Minify
                      </button>
                    </div>
                  )}
                </div>

                {bodyMode === "none" && (
                  <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] p-6 text-xs text-[var(--vz-text-muted)]">
                    <p className="max-w-md text-center leading-relaxed">
                      This request does not have a body. Select{" "}
                      <strong className="font-semibold text-[var(--vz-text-secondary)]">
                        raw (JSON / Text / XML)
                      </strong>
                      ,{" "}
                      <strong className="font-semibold text-[var(--vz-text-secondary)]">
                        form-data
                      </strong>
                      ,{" "}
                      <strong className="font-semibold text-[var(--vz-text-secondary)]">
                        urlencoded
                      </strong>
                      , or{" "}
                      <strong className="font-semibold text-[var(--vz-text-secondary)]">
                        binary
                      </strong>{" "}
                      above.
                    </p>
                  </div>
                )}

                {bodyMode === "raw" && (
                  <CodeEditor
                    ariaLabel="Raw request body"
                    value={rawBody}
                    onChange={(content) =>
                      setBodyConfig({ mode: "raw", language: rawLang, content })
                    }
                    language={
                      rawLang === "json"
                        ? "json"
                        : rawLang === "javascript"
                          ? "javascript"
                          : "text"
                    }
                    placeholder={'{\n  "filter": { "role": "maintainer", "active": true }\n}'}
                    minHeight="120px"
                  />
                )}

                {bodyMode === "binary" && (
                  <div className="flex flex-col gap-2 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4 text-xs">
                    <label
                      htmlFor={`bin-path-${tab.id}`}
                      className="font-semibold text-[var(--vz-text-primary)]"
                    >
                      Binary File Path
                    </label>
                    <input
                      id={`bin-path-${tab.id}`}
                      value={req.body.mode === "binary" ? req.body.filePath : ""}
                      onChange={(e) => setBodyConfig({ mode: "binary", filePath: e.target.value })}
                      placeholder="/path/to/payload.bin"
                      className="h-9 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
                    />
                    <p className="text-[11px] text-[var(--vz-text-muted)]">
                      Velloz streams the raw file bytes directly from disk in the Tauri desktop
                      runtime.
                    </p>
                  </div>
                )}

                {bodyMode === "urlencoded" && (
                  <KeyValueTable
                    rows={urlEncoded}
                    onChange={(entries) => setBodyConfig({ mode: "urlencoded", entries })}
                  />
                )}

                {bodyMode === "formdata" && (
                  <KeyValueTable
                    rows={formData}
                    onChange={(entries) => setBodyConfig({ mode: "formdata", entries })}
                  />
                )}
              </div>
            )}

            {section === "scripts" && (
              <div className="flex h-full flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1 rounded-full border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setScriptPhase("pre")}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                        scriptPhase === "pre"
                          ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                          : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                      }`}
                    >
                      <span>Pre-request</span>
                      {req.preRequestScript.trim() && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setScriptPhase("post")}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                        scriptPhase === "post"
                          ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                          : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                      }`}
                    >
                      <span>Post-response</span>
                      {req.testScript.trim() && (
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 font-mono text-[10px] font-semibold text-[var(--vz-text-muted)]">
                      vz snippets:
                    </span>
                    {(scriptPhase === "pre" ? VZ_PRE_SNIPPETS : VZ_POST_SNIPPETS).map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() => {
                          if (scriptPhase === "pre") {
                            const next = req.preRequestScript.trim()
                              ? `${req.preRequestScript.trimEnd()}\n\n${s.code}`
                              : s.code;
                            updateTabRequest(tab.id, { preRequestScript: next });
                          } else {
                            const next = req.testScript.trim()
                              ? `${req.testScript.trimEnd()}\n\n${s.code}`
                              : s.code;
                            updateTabRequest(tab.id, { testScript: next });
                          }
                        }}
                        className="rounded-full border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--vz-text-secondary)] transition-colors hover:border-[var(--vz-primary-brand)] hover:text-[var(--vz-primary)]"
                      >
                        + {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                {scriptPhase === "pre" ? (
                  <CodeEditor
                    ariaLabel="Pre-request vz script"
                    value={req.preRequestScript}
                    onChange={(preRequestScript) => updateTabRequest(tab.id, { preRequestScript })}
                    language="javascript"
                    placeholder={
                      "// Pre-request JavaScript using vz (or pm alias)\n// Example: vz.environment.set('nonce', String(Date.now()));"
                    }
                    minHeight="128px"
                  />
                ) : (
                  <CodeEditor
                    ariaLabel="Post-response vz script"
                    value={req.testScript}
                    onChange={(testScript) => updateTabRequest(tab.id, { testScript })}
                    language="javascript"
                    placeholder={
                      "vz.test('Status code is 200', () => {\n  vz.expect(vz.response.code).to.eql(200);\n});"
                    }
                    minHeight="128px"
                  />
                )}
              </div>
            )}

            {section === "settings" && (
              <RequestSettingsTab
                settings={req.settings}
                workspaceDefaults={defaults}
                onChange={(settings) => updateTabRequest(tab.id, { settings })}
                onOpenWorkspaceSettings={() => setSettingsModalOpen(true)}
              />
            )}
          </div>
        </section>

        {/* Draggable Horizontal Row Resizer (Bottom Layout) */}
        {!isRight && (
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="Resize request and response height"
            title="Drag to resize height"
            onMouseDown={(e) => {
              draggingRowRef.current = true;
              e.preventDefault();
            }}
            className="group relative flex h-1 shrink-0 cursor-row-resize select-none items-center justify-center before:absolute before:-inset-y-1 before:inset-x-0"
          >
            <div className="h-0.5 w-12 rounded-full bg-transparent transition-colors duration-150 group-hover:bg-[var(--vz-primary-brand)]" />
          </div>
        )}

        {/* Response Inspector Card */}
        <ResponsePane response={response} />
      </div>
    </div>
  );
}
