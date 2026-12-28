import { useEffect, useRef, useState } from "react";
import { AlignLeft, ChevronDown, Code2, Save, Send } from "lucide-react";
import { beautifyJson, minifyJson } from "../../lib/jsonFormat";
import { isTauriRuntime, sendHttpRequest, teamSendPresence } from "../../lib/tauri";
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
import { VarInput } from "../shared/VarInput";
import { AuthTab } from "./AuthTab";
import { HttpBodyTab } from "./HttpBodyTab";
import { HttpDocsTab } from "./HttpDocsTab";
import { HttpScriptsTab } from "./HttpScriptsTab";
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
    teamPresence,
    teamStatus,
  } = useWorkbenchStore();

  const [section, setSection] = useState<RequestSection>("body");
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

  useEffect(() => {
    void teamSendPresence(activeWorkspaceId, req.id, section);
  }, [activeWorkspaceId, req.id, section]);

  const activeTeammates = teamPresence.filter(
    (p) => p.requestId === req.id && p.memberId !== teamStatus?.memberId,
  );
  const urlFocusedBy = activeTeammates.find((p) => p.field === "url");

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

        <div
          className={`flex min-w-0 flex-1 items-center rounded-full px-1 ${
            urlFocusedBy ? "ring-2 ring-amber-400" : ""
          }`}
          title={urlFocusedBy ? `${urlFocusedBy.name} is editing URL` : undefined}
          onFocusCapture={() => void teamSendPresence(activeWorkspaceId, req.id, "url")}
        >
          <VarInput
            ariaLabel="Request URL"
            value={req.url}
            onChange={(val) => updateTabUrl(tab.id, val)}
            placeholder="https://{{base_url}}/api/v1/users"
          />
        </div>

        <button
          type="button"
          title="Save Request (CMD + S)"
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
          title="Send Request (CMD + Enter)"
          disabled={sending}
          onClick={() => void handleSend()}
          className="vz-btn-primary inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-60"
        >
          <Send className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>{sending ? "Sending..." : "Send"}</span>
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
                const peerEditing = activeTeammates.find((p) => p.field === item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    title={peerEditing ? `${peerEditing.name} is editing ${item.label}` : undefined}
                    onClick={() => setSection(item.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors duration-150 ${
                      active
                        ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                        : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
                    } ${peerEditing ? "ring-2 ring-amber-400" : ""}`}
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
              <HttpDocsTab
                request={req}
                onChangeDescription={(description) => updateTabRequest(tab.id, { description })}
              />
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
              <HttpBodyTab
                tabId={tab.id}
                body={req.body}
                bodyMode={bodyMode}
                rawLang={rawLang}
                rawBody={rawBody}
                formData={formData}
                urlEncoded={urlEncoded}
                onChangeBody={setBodyConfig}
                onBeautify={handleBeautify}
                onMinify={handleMinify}
              />
            )}
            {section === "scripts" && (
              <HttpScriptsTab
                preRequestScript={req.preRequestScript}
                testScript={req.testScript}
                onChangePre={(preRequestScript) => updateTabRequest(tab.id, { preRequestScript })}
                onChangePost={(testScript) => updateTabRequest(tab.id, { testScript })}
              />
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
