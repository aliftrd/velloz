import { useState } from "react";
import { RefreshCw, Send } from "lucide-react";
import { introspectGraphql, isTauriRuntime, sendHttpRequest } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { GraphQLIntrospectionResult, HttpResponse, RequestItem } from "../../types/velloz";
import { ResponsePane } from "./ResponsePane";

export function GraphQLWorkbench() {
  const { activeWorkspaceId, getActiveEnvMap, addConsoleLog } = useWorkbenchStore();
  const [url, setUrl] = useState("https://countries.trevorblades.com/");
  const [query, setQuery] = useState("query {\n  countries {\n    code\n    name\n  }\n}");
  const [variables, setVariables] = useState("{}");
  const [operationName, setOperationName] = useState("");
  const [schema, setSchema] = useState<GraphQLIntrospectionResult | null>(null);
  const [response, setResponse] = useState<HttpResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const buildRequest = (): RequestItem => ({
    id: `gql-${Date.now()}`,
    name: "GraphQL Query",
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
        const totalMs = Math.round(performance.now() - started);
        setResponse({
          status: r.status,
          statusText: r.statusText,
          headers: [],
          body,
          isBinary: false,
          sizeBytes: body.length,
          timing: { dnsMs: 0, tcpMs: 0, tlsMs: 0, ttfbMs: totalMs, downloadMs: 0, totalMs },
          tests: [],
          consoleLogs: [],
        });
      }
    } catch (e) {
      addConsoleLog("error", e instanceof Error ? e.message : String(e));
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
    <div className="flex h-full flex-col overflow-hidden text-xs">
      <div className="flex items-center gap-2 border-b border-[var(--vz-divider)] p-3">
        <span className="rounded bg-[#F9A8D4] px-2 py-1 font-black text-[#111111]">GQL</span>
        <input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="flex-1 rounded-md border-2 border-[var(--vz-ink)] bg-[var(--vz-panel)] px-2.5 py-1.5 font-medium outline-none"
        />
        <input
          value={operationName}
          onChange={(e) => setOperationName(e.target.value)}
          placeholder="Operation (optional)"
          className="w-40 rounded-md border border-[var(--vz-divider)] bg-transparent px-2 py-1.5 outline-none"
        />
        <button
          type="button"
          onClick={handleIntrospect}
          className="vz-btn flex items-center gap-1 rounded-md bg-[#C4B5FD] px-2.5 py-1.5 font-black text-[#111111]"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Schema
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={handleSend}
          className="vz-btn flex items-center gap-1 rounded-md bg-[#6EE7B7] px-3 py-1.5 font-black text-[#111111]"
        >
          <Send className="h-3.5 w-3.5" /> Run
        </button>
      </div>

      <div className="grid flex-1 grid-cols-2 overflow-hidden">
        <div className="flex flex-col border-r border-[var(--vz-divider)]">
          <div className="grid flex-1 grid-rows-[2fr_1fr]">
            <textarea
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="resize-none border-b border-[var(--vz-divider)] bg-transparent p-3 font-mono outline-none"
            />
            <textarea
              value={variables}
              onChange={(e) => setVariables(e.target.value)}
              placeholder="Variables JSON"
              className="resize-none bg-transparent p-3 font-mono outline-none"
            />
          </div>
          {schema && (
            <div className="max-h-36 overflow-y-auto border-t border-[var(--vz-divider)] p-2">
              <div className="font-black uppercase">
                Queries ({schema.queries.length}) · Mutations ({schema.mutations.length}) · Types (
                {schema.types.length})
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {schema.queries.slice(0, 20).map((q) => (
                  <span key={q.name} className="rounded bg-[#5CE1E6]/40 px-1.5 py-0.5 font-mono">
                    {q.name}: {q.type}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
        <ResponsePane response={response} />
      </div>
    </div>
  );
}
