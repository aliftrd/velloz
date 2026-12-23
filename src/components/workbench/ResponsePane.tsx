import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { beautifyJson } from "../../lib/jsonFormat";
import type { HttpResponse } from "../../types/velloz";

interface ResponsePaneProps {
  response: HttpResponse | null;
}

export function ResponsePane({ response }: ResponsePaneProps) {
  const [tab, setTab] = useState<"body" | "headers" | "cookies" | "tests" | "visualizer">("body");
  const [rawView, setRawView] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!response) {
    return (
      <div className="flex h-full items-center justify-center text-xs font-semibold text-[var(--vz-muted)]">
        Hit Send (Cmd/Ctrl+Enter) to inspect response body, headers, cookies, timing, and tests.
      </div>
    );
  }

  let prettyBody = response.body;
  try {
    prettyBody = beautifyJson(response.body);
  } catch {
    // non-JSON response
  }

  const copyBody = async () => {
    try {
      await navigator.clipboard.writeText(rawView ? response.body : prettyBody);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-[var(--vz-divider)] px-3 py-1.5 text-xs">
        <div className="flex items-center gap-3 font-bold">
          {(["body", "headers", "cookies", "tests", "visualizer"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`uppercase ${
                tab === t ? "underline decoration-2 underline-offset-4" : "text-[var(--vz-muted)]"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] font-bold">
          {tab === "body" && (
            <>
              <button
                type="button"
                onClick={() => setRawView((v) => !v)}
                className="rounded border border-[var(--vz-divider)] px-1.5 py-0.5 text-[10px]"
              >
                {rawView ? "Pretty" : "Raw"}
              </button>
              <button
                type="button"
                onClick={copyBody}
                className="flex items-center gap-1 rounded border border-[var(--vz-divider)] px-1.5 py-0.5 text-[10px]"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied ? "Copied" : "Copy"}
              </button>
            </>
          )}
          <span
            className={`rounded px-1.5 py-0.5 text-[#111111] ${
              response.status >= 200 && response.status < 300
                ? "bg-[#6EE7B7]"
                : response.status >= 400
                  ? "bg-[#FB7185]"
                  : "bg-[#FDE047]"
            }`}
          >
            {response.status} {response.statusText}
          </span>
          <span title={`TTFB: ${response.timing.ttfbMs}ms | Download: ${response.timing.downloadMs}ms`}>
            {response.timing.totalMs} ms
          </span>
          <span>{response.sizeBytes} B</span>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-3 font-mono text-xs">
        {tab === "body" && <pre className="whitespace-pre-wrap">{rawView ? response.body : prettyBody}</pre>}
        {tab === "headers" && (
          <div className="space-y-1">
            {response.headers.map((h) => (
              <div key={h.id}>
                <strong>{h.key}:</strong> {h.value}
              </div>
            ))}
          </div>
        )}
        {tab === "cookies" && (
          <div className="space-y-1">
            {!response.cookies?.length
              ? "No Set-Cookie headers returned."
              : response.cookies.map((c) => (
                  <div key={c.id}>
                    <strong>{c.name}</strong>={c.value} ({c.domain}
                    {c.path})
                  </div>
                ))}
          </div>
        )}
        {tab === "tests" && (
          <div>
            {response.tests.length === 0
              ? "No test assertions run."
              : response.tests.map((t, i) => (
                  <div key={i} className={t.passed ? "text-emerald-600" : "text-rose-500"}>
                    [{t.passed ? "PASS" : "FAIL"}] {t.name} {t.error ? `— ${t.error}` : ""}
                  </div>
                ))}
          </div>
        )}
        {tab === "visualizer" &&
          (response.visualizerHtml ? (
            <iframe
              title="Response Visualizer"
              sandbox="allow-scripts"
              srcDoc={response.visualizerHtml}
              className="h-full w-full border-0"
            />
          ) : (
            <div>No visualizer template set by script.</div>
          ))}
      </div>
    </div>
  );
}
