import { useState } from "react";
import { AlertCircle, Braces, Check, CheckCircle2, Copy, Layers, XCircle } from "lucide-react";
import { beautifyJson } from "../../lib/jsonFormat";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { HttpResponse } from "../../types/velloz";
import { ColoredResponseBody } from "../shared/ColoredResponseBody";
import { PingoMascot } from "../shared/PingoMascot";

interface ResponsePaneProps {
  response: HttpResponse | null;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ResponsePane({ response }: ResponsePaneProps) {
  const { setVarsInspectorOpen, setEnvModalOpen } = useWorkbenchStore();
  const [tab, setTab] = useState<"pretty" | "raw" | "headers" | "cookies" | "tests" | "visualizer">(
    "pretty",
  );
  const [copied, setCopied] = useState(false);

  if (!response) {
    return (
      <section
        aria-label="Response Inspector"
        className="vz-card flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-hidden rounded-[20px] p-4 text-center"
      >
        <PingoMascot
          variant="inspect"
          size={64}
          className="rounded-2xl border border-[var(--vz-border-card)]"
          label="Pingo waiting for response"
        />
        <div className="flex flex-col gap-1">
          <p className="text-sm font-bold text-[var(--vz-text-primary)]">Ready to inspect response</p>
          <p className="text-xs text-[var(--vz-text-muted)]">
            Hit <span className="font-mono font-semibold text-[var(--vz-primary)]">Send (CMD + Enter)</span>{" "}
            to inspect formatted body, headers, cookies, timing, and tests.
          </p>
        </div>
      </section>
    );
  }

  if (response.error) {
    const unresolvedMatches = Array.from(
      new Set(
        Array.from(`${response.error} ${response.resolvedUrl ?? ""}`.matchAll(/\{\{\s*([^{}\s]+)\s*\}\}/g)).map(
          (m) => m[1],
        ),
      ),
    );
    return (
      <section
        aria-label="Response Inspector"
        className="vz-card flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--vz-border-card)] pb-2">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs font-semibold"
              style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
            >
              <AlertCircle className="h-3.5 w-3.5" strokeWidth={2} />
              ERROR
            </span>
            <span className="text-xs font-semibold text-[var(--vz-text-primary)]">
              Could not send request
            </span>
            {response.timing.totalMs > 0 && (
              <span className="font-mono text-xs tabular-nums text-[var(--vz-text-muted)]">
                {response.timing.totalMs}ms
              </span>
            )}
          </div>
          <PingoMascot
            variant="inspect"
            size={34}
            className="shrink-0 rounded-xl border border-[var(--vz-border-card)]"
            label="Pingo inspecting request error"
          />
        </div>

        <div className="flex min-h-0 flex-1 flex-col justify-center gap-2.5 overflow-y-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3">
          <div
            role="alert"
            className="rounded-xl border px-4 py-3 font-mono text-xs leading-relaxed break-all"
            style={{
              backgroundColor: "var(--vz-danger-bg)",
              borderColor: "color-mix(in srgb, var(--vz-danger-fg) 30%, transparent)",
              color: "var(--vz-danger-fg)",
            }}
          >
            {response.error}
          </div>

          {unresolvedMatches.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-4 py-3 text-xs">
              <div className="flex flex-col gap-1">
                <span className="font-semibold text-[var(--vz-text-primary)]">
                  Unresolved variable{unresolvedMatches.length > 1 ? "s" : ""} detected
                </span>
                <div className="flex flex-wrap items-center gap-1.5 text-[var(--vz-text-secondary)]">
                  {unresolvedMatches.map((name) => (
                    <span
                      key={name}
                      className="rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold"
                      style={{
                        backgroundColor: "var(--vz-danger-bg)",
                        color: "var(--vz-danger-fg)",
                      }}
                    >
                      {`{{${name}}}`}
                    </span>
                  ))}
                  <span>is not defined in your active environment or globals.</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setEnvModalOpen(true)}
                  className="vz-btn-primary inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
                >
                  <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Set Environment
                </button>
                <button
                  type="button"
                  onClick={() => setVarsInspectorOpen(true)}
                  className="vz-btn-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
                >
                  <Braces className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Inspect Vars
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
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
      await navigator.clipboard.writeText(tab === "raw" ? response.body : prettyBody);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard unavailable
    }
  };

  const statusStyle =
    response.status >= 200 && response.status < 300
      ? { backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }
      : response.status >= 400
        ? { backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }
        : { backgroundColor: "var(--vz-warning-bg)", color: "var(--vz-warning-fg)" };

  return (
    <section
      aria-label="Response Inspector"
      className="vz-card flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5"
    >
      {/* Status Telemetry Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--vz-border-card)] pb-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className="rounded-full px-3 py-1 font-mono text-xs font-semibold"
            style={statusStyle}
          >
            {response.status} {response.statusText}
          </span>
          <span
            title={`DNS ${response.timing.dnsMs}ms · TCP ${response.timing.tcpMs}ms · TLS ${response.timing.tlsMs}ms · TTFB ${response.timing.ttfbMs}ms · Download ${response.timing.downloadMs}ms`}
            className="font-mono text-xs font-medium tabular-nums text-[var(--vz-text-secondary)]"
          >
            {response.timing.totalMs}ms
          </span>
          <span className="font-mono text-xs font-medium tabular-nums text-[var(--vz-text-secondary)]">
            {formatBytes(response.sizeBytes)}
          </span>
          <span className="font-mono text-[11px] text-[var(--vz-text-muted)]">
            DNS/TCP/TLS/TTFB
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={copyBody}
            className="vz-btn-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
          <PingoMascot
            variant="inspect"
            size={36}
            className="shrink-0 rounded-xl border border-[var(--vz-border-card)]"
            label="Pingo inspecting response"
          />
        </div>
      </div>

      {/* Response View Tabs */}
      <div className="vz-no-scrollbar flex items-center gap-1.5 overflow-x-auto">
        {(
          [
            ["pretty", "Pretty"],
            ["raw", "Raw"],
            ["headers", `Headers (${response.headers.length})`],
            ["cookies", `Cookies (${response.cookies?.length ?? 0})`],
            ["tests", `Tests (${response.tests.length})`],
            ["visualizer", "Visualizer"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-150 ${
              tab === id
                ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Response Body Content */}
      <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2.5 font-mono text-[13px] leading-relaxed text-[var(--vz-text-primary)]">
        {tab === "pretty" && (
          <ColoredResponseBody content={prettyBody} contentType={response.contentType} />
        )}
        {tab === "raw" && (
          <ColoredResponseBody
            content={response.body}
            contentType={response.contentType}
            showLineNumbers={false}
          />
        )}
        {tab === "headers" && (
          <div className="flex flex-col gap-1.5">
            {response.headers.map((h) => (
              <div
                key={h.id}
                className="grid grid-cols-[180px_1fr] gap-3 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 py-2 text-xs"
              >
                <span className="font-semibold text-[var(--vz-text-secondary)]">{h.key}</span>
                <span className="break-all text-[var(--vz-text-primary)]">{h.value}</span>
              </div>
            ))}
          </div>
        )}
        {tab === "cookies" && (
          <div className="flex flex-col gap-1.5 text-xs">
            {!response.cookies?.length ? (
              <p className="text-[var(--vz-text-muted)]">No Set-Cookie headers returned.</p>
            ) : (
              response.cookies.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 py-2"
                >
                  <strong className="text-[var(--vz-primary)]">{c.name}</strong>={c.value}{" "}
                  <span className="text-[var(--vz-text-muted)]">
                    ({c.domain}
                    {c.path})
                  </span>
                </div>
              ))
            )}
          </div>
        )}
        {tab === "tests" && (
          <div className="flex flex-col gap-2 text-xs">
            {response.tests.length === 0 ? (
              <p className="text-[var(--vz-text-muted)]">No test assertions executed.</p>
            ) : (
              response.tests.map((t, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 py-2"
                >
                  <span className="flex items-center gap-2 font-sans font-medium">
                    {t.passed ? (
                      <CheckCircle2
                        className="h-4 w-4"
                        style={{ color: "var(--vz-success-fg)" }}
                        strokeWidth={1.75}
                      />
                    ) : (
                      <XCircle
                        className="h-4 w-4"
                        style={{ color: "var(--vz-danger-fg)" }}
                        strokeWidth={1.75}
                      />
                    )}
                    {t.name}
                  </span>
                  <span
                    className="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                    style={
                      t.passed
                        ? { backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }
                        : { backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }
                    }
                  >
                    {t.passed ? "PASS" : "FAIL"}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
        {tab === "visualizer" &&
          (response.visualizerHtml ? (
            <iframe
              title="Response Visualizer"
              sandbox="allow-scripts"
              srcDoc={response.visualizerHtml}
              className="h-full w-full rounded-xl border-0 bg-white"
            />
          ) : (
            <p className="text-xs text-[var(--vz-text-muted)]">
              No visualizer template set by script. Call{" "}
              <code className="font-mono text-[var(--vz-primary)]">vz.visualizer.set(...)</code> in
              a post-response script to render HTML.
            </p>
          ))}
      </div>
    </section>
  );
}
