import { useState } from "react";
import { BookOpen, Play } from "lucide-react";
import { introspectGraphql, isTauriRuntime, sendHttpRequest } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { GraphQLIntrospectionResult, HttpResponse, RequestItem, WorkbenchTab } from "../../types/velloz";
import { CodeEditor } from "../shared/CodeEditor";
import { VarInput } from "../shared/VarInput";
import { ResponsePane } from "./ResponsePane";

interface GraphQLWorkbenchProps {
  tab?: WorkbenchTab;
}

export function GraphQLWorkbench({ tab }: GraphQLWorkbenchProps) {
  const { activeWorkspaceId, responseLayout, getActiveEnvMap, addConsoleLog, updateTabUrl } =
    useWorkbenchStore();
  const initialGql = tab?.request?.body.mode === "graphql" ? tab.request.body : null;
  const [url, setUrl] = useState(tab?.url || "https://countries.trevorblades.com/");
  const [query, setQuery] = useState(
    initialGql?.query || "query GetCountries {\n  countries {\n    code\n    name\n  }\n}",
  );
  const [variables, setVariables] = useState(initialGql?.variables || "{}");
  const [operationName, setOperationName] = useState(initialGql?.operationName || "");
  const [schema, setSchema] = useState<GraphQLIntrospectionResult | null>(null);
  const [response, setResponse] = useState<HttpResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const buildRequest = (): RequestItem => ({
    id: tab?.entityId ?? `gql-${Date.now()}`,
    name: tab?.title ?? "GraphQL Query",
    protocol: "graphql",
    method: "POST",
    url,
    params: [],
    headers: [{ id: "h-ct", key: "Content-Type", value: "application/json", enabled: true }],
    body: { mode: "graphql", query, variables, operationName: operationName || null },
    preRequestScript: "",
    testScript: "",
  });

  const handleSend = async () => {
    setLoading(true);
    try {
      if (isTauriRuntime()) {
        const res = await sendHttpRequest(activeWorkspaceId, buildRequest(), getActiveEnvMap());
        setResponse(res);
      } else {
        const started = performance.now();
        const r = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query,
            variables: JSON.parse(variables || "{}"),
            operationName: operationName || undefined,
          }),
        });
        const body = await r.text();
        const totalMs = Math.max(1, Math.round(performance.now() - started));
        setResponse({
          status: r.status,
          statusText: r.statusText || "OK",
          headers: Array.from(r.headers.entries()).map(([key, value], idx) => ({
            id: `gh-${idx}`,
            key,
            value,
            enabled: true,
          })),
          body,
          isBinary: false,
          sizeBytes: new Blob([body]).size,
          timing: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: totalMs, downloadMs: 0, totalMs },
          tests: [],
          consoleLogs: [],
        });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      addConsoleLog("error", message);
      setResponse({
        status: 0,
        statusText: "Error",
        headers: [],
        body: "",
        isBinary: false,
        sizeBytes: 0,
        timing: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: 0, downloadMs: 0, totalMs: 0 },
        tests: [],
        consoleLogs: [],
        resolvedUrl: url,
        resolvedMethod: "POST",
        error: message,
      });
    } finally {
      setLoading(false);
    }
  };

  const handleIntrospect = async () => {
    if (!isTauriRuntime()) {
      addConsoleLog("info", "Schema Introspection runs via the Tauri desktop backend.");
      return;
    }
    try {
      const res = await introspectGraphql(buildRequest(), getActiveEnvMap());
      setSchema(res);
      addConsoleLog(
        "info",
        `Introspected schema: ${res.queries.length} queries, ${res.mutations.length} mutations, ${res.types.length} types.`,
      );
    } catch (e) {
      addConsoleLog("error", e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden text-xs">
      <div className="vz-card flex items-center gap-2 rounded-full p-1.5">
        <span
          className="inline-flex h-9 shrink-0 items-center rounded-full px-4 font-mono text-xs font-semibold"
          style={{ backgroundColor: "var(--vz-graphql-bg)", color: "var(--vz-graphql-text)" }}
        >
          GQL
        </span>
        <div className="min-w-0 flex-1 px-1">
          <VarInput
            value={url}
            onChange={(val) => {
              setUrl(val);
              if (tab) updateTabUrl(tab.id, val);
            }}
            placeholder="https://{{base_url}}/graphql"
          />
        </div>
        <input
          value={operationName}
          onChange={(e) => setOperationName(e.target.value)}
          placeholder="Operation (optional)"
          className="h-9 w-40 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs text-[var(--vz-text-primary)] outline-none"
        />
        <button
          type="button"
          onClick={() => void handleIntrospect()}
          className="vz-btn-pill inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
        >
          <BookOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Introspect Schema</span>
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleSend()}
          className="vz-btn-primary inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-60"
        >
          <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>{loading ? "Running..." : "Query"}</span>
        </button>
      </div>

      <div
        className={`grid min-h-0 flex-1 gap-1 overflow-hidden ${
          responseLayout === "right" ? "grid-cols-2" : "grid-rows-2"
        }`}
      >
        <section className="vz-card flex min-h-0 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5">
          <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] pb-2">
            <span className="rounded-full bg-[var(--vz-primary-soft)] px-3 py-1 text-xs font-semibold text-[var(--vz-primary)]">
              Query &amp; Variables
            </span>
          </div>
          <CodeEditor
            ariaLabel="GraphQL query editor"
            value={query}
            onChange={setQuery}
            language="text"
            placeholder="query GetItems { items { id name } }"
            minHeight="160px"
          />
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[var(--vz-text-secondary)]">
              Variables JSON
            </span>
            <CodeEditor
              ariaLabel="GraphQL variables JSON editor"
              value={variables}
              onChange={setVariables}
              language="json"
              placeholder='{ "limit": 10 }'
              minHeight="84px"
              className="flex-none"
            />
          </div>
          {schema && (
            <div className="max-h-28 overflow-y-auto rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2.5">
              <div className="font-semibold text-[var(--vz-text-primary)]">
                Queries ({schema.queries.length}) · Mutations ({schema.mutations.length}) · Types (
                {schema.types.length})
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {schema.queries.slice(0, 20).map((q) => (
                  <span
                    key={q.name}
                    className="rounded-full bg-[var(--vz-primary-soft)] px-2 py-0.5 font-mono text-[11px] text-[var(--vz-primary)]"
                  >
                    {q.name}: {q.type}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        <ResponsePane response={response} />
      </div>
    </div>
  );
}
