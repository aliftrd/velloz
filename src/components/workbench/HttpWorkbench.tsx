import { useState } from "react";
import { Code2, Save, Send, Sparkles, Wand2 } from "lucide-react";
import { beautifyJson, minifyJson } from "../../lib/jsonFormat";
import { isTauriRuntime, sendHttpRequest } from "../../lib/tauri";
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
import { ResponsePane } from "./ResponsePane";

const METHODS: HttpMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

interface HttpWorkbenchProps {
  tab: WorkbenchTab;
}

export function HttpWorkbench({ tab }: HttpWorkbenchProps) {
  const {
    activeWorkspaceId,
    updateTabMethod,
    updateTabUrl,
    updateTabRequest,
    getActiveEnvMap,
    addHistoryEntry,
    setPostbotOpen,
    setCodeGenModalOpen,
    addConsoleLog,
  } = useWorkbenchStore();

  const [section, setSection] = useState<"params" | "headers" | "auth" | "body" | "scripts">(
    "params",
  );
  const [bodyMode, setBodyMode] = useState<BodyConfig["mode"]>(tab.request?.body.mode ?? "none");
  const [rawLang, setRawLang] = useState(
    tab.request?.body.mode === "raw" ? tab.request.body.language : "json",
  );
  const [rawBody, setRawBody] = useState(
    tab.request?.body.mode === "raw" ? tab.request.body.content : "",
  );
  const [urlEncoded, setUrlEncoded] = useState<KeyValue[]>(
    tab.request?.body.mode === "urlencoded" ? tab.request.body.entries : [],
  );
  const [formData, setFormData] = useState<KeyValue[]>(
    tab.request?.body.mode === "formdata" ? tab.request.body.entries : [],
  );
  const [response, setResponse] = useState<HttpResponse | null>(null);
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

  const syncBody = (nextMode: BodyConfig["mode"], nextRaw = rawBody, nextLang = rawLang) => {
    setBodyMode(nextMode);
    let body: BodyConfig = { mode: "none" };
    if (nextMode === "raw") body = { mode: "raw", language: nextLang, content: nextRaw };
    else if (nextMode === "urlencoded") body = { mode: "urlencoded", entries: urlEncoded };
    else if (nextMode === "formdata") body = { mode: "formdata", entries: formData };
    updateTabRequest(tab.id, { body });
  };

  const handleBeautify = () => {
    try {
      const formatted = beautifyJson(rawBody);
      setRawBody(formatted);
      syncBody("raw", formatted, rawLang);
    } catch (e) {
      addConsoleLog("warn", `JSON Beautify skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleMinify = () => {
    try {
      const mini = minifyJson(rawBody);
      setRawBody(mini);
      syncBody("raw", mini, rawLang);
    } catch (e) {
      addConsoleLog("warn", `JSON Minify skipped: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  const handleSend = async () => {
    setSending(true);
    const envVars = getActiveEnvMap();
    const resolvedPreview = req.url.replace(/\{\{\s*([^{}\s]+)\s*\}\}/g, (m, k: string) =>
      k in envVars ? envVars[k] : m,
    );
    addConsoleLog("network", `${req.method} ${resolvedPreview}`);

    try {
      let res: HttpResponse;
      if (isTauriRuntime()) {
        res = await sendHttpRequest(activeWorkspaceId, req, envVars);
      } else {
        const started = performance.now();
        const fetchRes = await fetch(resolvedPreview, {
          method: req.method,
          body:
            req.method !== "GET" && req.method !== "HEAD" && req.body.mode === "raw"
              ? req.body.content
              : undefined,
        });
        const text = await fetchRes.text();
        const totalMs = Math.round(performance.now() - started);
        res = {
          status: fetchRes.status,
          statusText: fetchRes.statusText,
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
          resolvedUrl: resolvedPreview,
          resolvedMethod: req.method,
        };
      }
      setResponse(res);
      addHistoryEntry({
        id: `hist-${Date.now()}`,
        workspaceId: activeWorkspaceId,
        method: req.method,
        url: res.resolvedUrl ?? resolvedPreview,
        status: res.status,
        durationMs: res.timing.totalMs,
        sizeBytes: res.sizeBytes,
        timestamp: new Date().toISOString(),
        request: req,
      });
    } catch (err) {
      addConsoleLog("error", err instanceof Error ? err.message : String(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-[var(--vz-divider)] p-3">
        <select
          aria-label="HTTP method"
          value={req.method}
          onChange={(e) => updateTabMethod(tab.id, e.target.value as HttpMethod)}
          className="vz-btn rounded-md bg-[#C4B5FD] px-2.5 py-1.5 text-xs font-black text-[#111111]"
        >
          {METHODS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>

        <div className="flex flex-1 items-center rounded-md border-2 border-[var(--vz-ink)] bg-[var(--vz-panel)] px-2.5 py-1.5">
          <VarInput
            value={req.url}
            onChange={(val) => updateTabUrl(tab.id, val)}
            placeholder="https://api.example.com/v1/{{resource}}"
          />
        </div>

        <button
          type="button"
          disabled={sending}
          onClick={handleSend}
          className="vz-btn flex items-center gap-1.5 rounded-md bg-[#6EE7B7] px-3.5 py-1.5 text-xs font-black text-[#111111] disabled:opacity-60"
        >
          <Send className="h-3.5 w-3.5" />
          <span>{sending ? "Sending..." : "Send"}</span>
        </button>

        <button
          type="button"
          title="Save Request"
          className="vz-btn rounded-md bg-[var(--vz-panel)] p-1.5"
        >
          <Save className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title="Code Snippet Generator"
          onClick={() => setCodeGenModalOpen(true)}
          className="vz-btn rounded-md bg-[#5CE1E6] p-1.5 text-[#111111]"
        >
          <Code2 className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title="Postbot AI Assistant"
          onClick={() => setPostbotOpen(true)}
          className="vz-btn rounded-md bg-[#F9A8D4] p-1.5 text-[#111111]"
        >
          <Sparkles className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-4 border-b border-[var(--vz-divider)] px-3 text-xs font-bold">
        {(["params", "headers", "auth", "body", "scripts"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSection(s)}
            className={`border-b-2 py-2 uppercase ${
              section === s
                ? "border-[var(--vz-ink)] text-[var(--vz-ink)]"
                : "border-transparent text-[var(--vz-muted)]"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="grid flex-1 grid-rows-2 overflow-hidden">
        <div className="overflow-y-auto border-b border-[var(--vz-divider)] p-3">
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
          {section === "auth" && (
            <AuthTab
              auth={req.auth ?? { type: "inherit" }}
              onChange={(auth: AuthConfig) => updateTabRequest(tab.id, { auth })}
            />
          )}
          {section === "body" && (
            <div className="flex h-full flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-bold">
                  {(["none", "raw", "urlencoded", "formdata"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => syncBody(m)}
                      className={`rounded border px-2 py-0.5 uppercase ${
                        bodyMode === m
                          ? "border-[var(--vz-ink)] bg-[#FDE047] text-[#111111]"
                          : "border-[var(--vz-divider)]"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                  {bodyMode === "raw" && (
                    <select
                      value={rawLang}
                      onChange={(e) => {
                        setRawLang(e.target.value);
                        syncBody("raw", rawBody, e.target.value);
                      }}
                      className="rounded border border-[var(--vz-divider)] bg-[var(--vz-panel)] px-1.5 py-0.5 font-mono text-[11px]"
                    >
                      <option value="json">JSON</option>
                      <option value="text">Text</option>
                      <option value="xml">XML</option>
                      <option value="html">HTML</option>
                      <option value="javascript">JavaScript</option>
                    </select>
                  )}
                </div>
                {bodyMode === "raw" && rawLang === "json" && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleBeautify}
                      className="flex items-center gap-1 rounded border border-[var(--vz-divider)] px-2 py-0.5 font-bold hover:border-[var(--vz-ink)]"
                    >
                      <Wand2 className="h-3 w-3" /> Beautify
                    </button>
                    <button
                      type="button"
                      onClick={handleMinify}
                      className="rounded border border-[var(--vz-divider)] px-2 py-0.5 font-bold hover:border-[var(--vz-ink)]"
                    >
                      Minify
                    </button>
                  </div>
                )}
              </div>

              {bodyMode === "raw" && (
                <textarea
                  value={rawBody}
                  onChange={(e) => {
                    setRawBody(e.target.value);
                    syncBody("raw", e.target.value, rawLang);
                  }}
                  placeholder='{"hello": "{{world}}"}'
                  className="min-h-28 flex-1 resize-none rounded border border-[var(--vz-divider)] bg-transparent p-2 font-mono text-xs outline-none"
                />
              )}
              {bodyMode === "urlencoded" && (
                <KeyValueTable
                  rows={urlEncoded}
                  onChange={(entries) => {
                    setUrlEncoded(entries);
                    updateTabRequest(tab.id, { body: { mode: "urlencoded", entries } });
                  }}
                />
              )}
              {bodyMode === "formdata" && (
                <KeyValueTable
                  rows={formData}
                  onChange={(entries) => {
                    setFormData(entries);
                    updateTabRequest(tab.id, { body: { mode: "formdata", entries } });
                  }}
                />
              )}
            </div>
          )}
          {section === "scripts" && (
            <div className="grid h-full grid-cols-2 gap-3 text-xs">
              <div className="flex flex-col gap-1">
                <label className="font-black uppercase text-[var(--vz-muted)]">Pre-request Script</label>
                <textarea
                  value={req.preRequestScript}
                  onChange={(e) => updateTabRequest(tab.id, { preRequestScript: e.target.value })}
                  placeholder="console.log('before send');"
                  className="flex-1 resize-none rounded border border-[var(--vz-divider)] bg-transparent p-2 font-mono outline-none"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="font-black uppercase text-[var(--vz-muted)]">Test Script</label>
                <textarea
                  value={req.testScript}
                  onChange={(e) => updateTabRequest(tab.id, { testScript: e.target.value })}
                  placeholder="pm.test('Status 200', () => pm.expect(pm.response.code).to.eql(200));"
                  className="flex-1 resize-none rounded border border-[var(--vz-divider)] bg-transparent p-2 font-mono outline-none"
                />
              </div>
            </div>
          )}
        </div>

        <ResponsePane response={response} />
      </div>
    </div>
  );
}
