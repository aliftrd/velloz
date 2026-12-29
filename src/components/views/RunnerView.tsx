import { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Database,
  Gauge,
  Layers,
  Play,
  Plus,
  Square,
  Timer,
  XCircle,
} from "lucide-react";
import {
  isTauriRuntime,
  listenEvent,
  runCollection,
  stopCollectionRun,
} from "../../lib/tauri";
import { methodBadgeStyle } from "../../lib/theme";
import { isStandaloneCollection } from "../../store/defaults";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import {
  TAURI_EVENTS,
  type RunnerItemResult,
  type RunnerSummary,
} from "../../types/velloz";
import { PingoMascot } from "../shared/PingoMascot";
import { SidebarResizer } from "../shared/SidebarResizer";

interface RunnerProgressPayload {
  runId: string;
  done: number;
  total: number;
  finished: boolean;
  cancelled: boolean;
  lastResult?: RunnerItemResult | null;
}

function parseIterationData(raw: string): Record<string, string>[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map((row) => {
      const out: Record<string, string> = {};
      if (row && typeof row === "object") {
        for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
          out[k] = v === null || v === undefined ? "" : String(v);
        }
      }
      return out;
    });
  }
  const lines = trimmed
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(",").map((c) => c.trim());
    const row: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) row[h] = cols[i] ?? "";
    });
    return row;
  });
}

export function RunnerView() {
  const {
    collections,
    activeWorkspaceId,
    activeEnvironmentId,
    sidebarWidth,
    sidebarCollapsed,
    addConsoleLog,
  } = useWorkbenchStore();
  const runnableCollections = collections.filter((c) => !isStandaloneCollection(c));
  const [collectionId, setCollectionId] = useState(runnableCollections[0]?.id ?? "");
  const [folderId, setFolderId] = useState<string>("");
  const [iterations, setIterations] = useState(1);
  const [delayMs, setDelayMs] = useState(0);
  const [dataDrawerOpen, setDataDrawerOpen] = useState(false);
  const [iterationDataRaw, setIterationDataRaw] = useState("");
  const [running, setRunning] = useState(false);
  const [currentRunId, setCurrentRunId] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [runs, setRuns] = useState<RunnerSummary[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "passed" | "failed">("all");
  const [selectedStepIdx, setSelectedStepIdx] = useState(0);

  const selectedCol = collections.find((c) => c.id === collectionId) ?? null;
  const selectedRun = runs.find((r) => r.runId === activeRunId) ?? runs[0] ?? null;

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listenEvent<RunnerProgressPayload>(TAURI_EVENTS.RUNNER_PROGRESS, (ev) => {
      setProgress(ev.finished ? null : { done: ev.done, total: ev.total });
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, []);

  const handleRun = async () => {
    if (!collectionId || running) return;
    let iterationData: Record<string, string>[] = [];
    try {
      iterationData = parseIterationData(iterationDataRaw);
    } catch (err) {
      addConsoleLog(
        "error",
        `Invalid iteration data: ${err instanceof Error ? err.message : String(err)}`,
      );
      return;
    }

    const runId = `run-${Date.now()}`;
    setRunning(true);
    setCurrentRunId(runId);
    setProgress(null);
    try {
      if (isTauriRuntime()) {
        const res = await runCollection({
          runId,
          workspaceId: activeWorkspaceId,
          collectionId,
          folderId: folderId || null,
          environmentId: activeEnvironmentId,
          iterations: iterationData.length > 0 ? iterationData.length : iterations,
          delayMs,
          iterationData,
        });
        setRuns((prev) => [res, ...prev]);
        setActiveRunId(res.runId);
        setSelectedStepIdx(0);
      } else {
        const col = collections.find((c) => c.id === collectionId);
        const scopedReqs = folderId
          ? (col?.folders.find((f) => f.id === folderId)?.requests ?? [])
          : [...(col?.requests ?? []), ...(col?.folders.flatMap((f) => f.requests) ?? [])];
        const allReqs = scopedReqs.filter((r) => r.protocol !== "websocket" && r.protocol !== "sse");
        const iterCount = iterationData.length > 0 ? iterationData.length : iterations;
        const results: RunnerItemResult[] = [];
        for (let iter = 1; iter <= iterCount; iter++) {
          for (const r of allReqs) {
            results.push({
              iteration: iter,
              requestId: r.id,
              requestName: r.name,
              method: r.method,
              url: r.url,
              status: 200,
              statusText: "OK",
              durationMs: 38,
              sizeBytes: 1024,
              tests: [
                { name: "Status code is 200", passed: true },
                { name: "Latency under 200ms", passed: true },
              ],
            });
          }
        }
        const mockSummary: RunnerSummary = {
          runId,
          workspaceId: activeWorkspaceId,
          collectionId,
          collectionName: col?.name ?? "Collection",
          folderId: folderId || null,
          iterations: iterCount,
          durationMs: results.reduce((acc, r) => acc + r.durationMs, 0),
          totalTests: results.length * 2,
          passedTests: results.length * 2,
          failedTests: 0,
          errorCount: 0,
          cancelled: false,
          results,
        };
        setRuns((prev) => [mockSummary, ...prev]);
        setActiveRunId(mockSummary.runId);
        setSelectedStepIdx(0);
        addConsoleLog("info", `Completed preview run for "${mockSummary.collectionName}".`);
      }
    } catch (e) {
      addConsoleLog("error", e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
      setCurrentRunId(null);
      setProgress(null);
    }
  };

  const results = selectedRun?.results ?? [];
  const filteredResults = results.filter((r) => {
    if (filter === "all") return true;
    const failed = Boolean(r.error) || r.tests.some((t) => !t.passed);
    return filter === "failed" ? failed : !failed;
  });
  const selectedStep = filteredResults[selectedStepIdx] ?? filteredResults[0] ?? null;

  const avgDuration = results.length
    ? Math.round(results.reduce((a, b) => a + b.durationMs, 0) / results.length)
    : 0;
  const passRate =
    selectedRun && selectedRun.totalTests > 0
      ? Math.round((selectedRun.passedTests / selectedRun.totalTests) * 100)
      : 100;

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden p-1 lg:flex-row lg:gap-0">
      {/* Contextual Sidebar: Run Suites */}
      {!sidebarCollapsed && (
        <>
          <aside
            aria-label="Run Suites Sidebar"
            style={{ width: `${sidebarWidth}px` }}
            className="vz-card-subtle flex shrink-0 flex-col justify-between gap-2.5 rounded-[20px] p-2.5"
          >
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">Run Suites</h2>
            <button
              type="button"
              onClick={() => void handleRun()}
              className="vz-btn-primary inline-flex h-7 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>New Run</span>
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pt-1">
            <span className="px-1 text-[11px] font-semibold text-[var(--vz-text-muted)]">
              Recent Runs
            </span>
            {runs.length === 0 ? (
              <p className="px-1 py-4 text-xs text-[var(--vz-text-muted)]">
                Click &ldquo;Run Collection&rdquo; to start a sequential suite run.
              </p>
            ) : (
              runs.map((run, idx) => {
                const active = selectedRun?.runId === run.runId;
                return (
                  <button
                    key={run.runId}
                    type="button"
                    onClick={() => {
                      setActiveRunId(run.runId);
                      setSelectedStepIdx(0);
                    }}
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
                        Run #{runs.length - idx} · {run.collectionName}
                      </span>
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            run.failedTests > 0 || run.errorCount > 0
                              ? "var(--vz-danger-fg)"
                              : "var(--vz-success-fg)",
                        }}
                      />
                    </div>
                    <div className="flex w-full items-center justify-between text-[11px]">
                      <span style={{ color: "var(--vz-success-fg)" }}>
                        {run.passedTests}/{run.totalTests || run.results.length} Passed
                      </span>
                      <span className="font-mono tabular-nums text-[var(--vz-text-muted)]">
                        {run.durationMs}ms
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-2">
          <PingoMascot
            variant="sending"
            size={40}
            className="shrink-0 rounded-xl border border-[var(--vz-border-card)]"
            label="Pingo running batch collection"
          />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-xs font-semibold text-[var(--vz-text-primary)]">
              Batch Runner
            </span>
            <span className="truncate text-[11px] font-medium text-[var(--vz-text-muted)]">
              Local deterministic runs
            </span>
          </div>
        </div>
      </aside>

      <SidebarResizer ariaLabel="Resize run suites sidebar" />
        </>
      )}

      {/* Main Runner Workspace */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 overflow-hidden">
        {/* Runner Header & Controls Card */}
        <article className="vz-card flex flex-col gap-3 rounded-[20px] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--vz-border-card)] pb-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
                <Play className="h-4 w-4 fill-current" strokeWidth={1.75} />
              </div>
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="truncate text-base font-bold text-[var(--vz-text-primary)]">
                    {selectedCol?.name ?? "Collection Runner"}
                  </h1>
                  {progress && (
                    <span className="rounded-full bg-[var(--vz-primary-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--vz-primary)]">
                      {progress.done}/{progress.total}
                    </span>
                  )}
                  {selectedRun && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: "var(--vz-success-bg)",
                        color: "var(--vz-success-fg)",
                      }}
                    >
                      <Check className="h-3 w-3" strokeWidth={2.25} />
                      <span className="font-mono tabular-nums">{passRate}%</span>
                      <span>
                        ({selectedRun.passedTests}/
                        {selectedRun.totalTests || selectedRun.results.length} passed)
                      </span>
                    </span>
                  )}
                </div>
                <span className="truncate text-xs text-[var(--vz-text-muted)]">
                  Execute collection requests sequentially with iterations, delays, and test
                  assertions
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {running && currentRunId ? (
                <button
                  type="button"
                  onClick={() => void stopCollectionRun(currentRunId)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold"
                  style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
                >
                  <Square className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Stop Run</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={running || !collectionId}
                  onClick={() => void handleRun()}
                  className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                >
                  <Play className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Run Collection</span>
                </button>
              )}
            </div>
          </div>

          <div
            className={`grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2 ${
              selectedCol && selectedCol.folders.length > 0
                ? "xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,0.75fr)_minmax(0,0.85fr)_auto]"
                : "xl:grid-cols-[minmax(0,1.6fr)_minmax(0,0.85fr)_minmax(0,0.95fr)_auto]"
            }`}
          >
            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor="runner-collection-select"
                className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]"
              >
                Collection
              </label>
              <div className="relative">
                <select
                  id="runner-collection-select"
                  aria-label="Select collection to run"
                  value={collectionId}
                  onChange={(e) => {
                    setCollectionId(e.target.value);
                    setFolderId("");
                  }}
                  className="h-9 w-full appearance-none rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] pl-3 pr-8 text-xs font-semibold text-[var(--vz-text-primary)] outline-none transition-colors focus:border-[var(--vz-primary-brand)]"
                >
                  {runnableCollections.length === 0 && <option value="">No collections yet</option>}
                  {runnableCollections.map((c) => (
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

            {selectedCol && selectedCol.folders.length > 0 && (
              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor="runner-folder-select"
                  className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]"
                >
                  Folder Scope
                </label>
                <div className="relative">
                  <select
                    id="runner-folder-select"
                    aria-label="Select folder scope"
                    value={folderId}
                    onChange={(e) => setFolderId(e.target.value)}
                    className="h-9 w-full appearance-none rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] pl-3 pr-8 text-xs font-semibold text-[var(--vz-text-secondary)] outline-none transition-colors focus:border-[var(--vz-primary-brand)]"
                  >
                    <option value="">All Folders</option>
                    {selectedCol.folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--vz-text-muted)]"
                    strokeWidth={2}
                  />
                </div>
              </div>
            )}

            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor="runner-iterations-input"
                className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]"
              >
                Iterations
              </label>
              <div className="flex h-9 items-center rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 focus-within:border-[var(--vz-primary-brand)]">
                <input
                  id="runner-iterations-input"
                  type="number"
                  min={1}
                  value={iterations}
                  onChange={(e) => setIterations(Math.max(1, Number(e.target.value)))}
                  className="vz-no-spin w-full min-w-0 bg-transparent font-mono text-xs font-semibold tabular-nums text-[var(--vz-text-primary)] outline-none"
                />
                <span className="ml-1.5 shrink-0 text-[11px] font-medium text-[var(--vz-text-muted)]">
                  runs
                </span>
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1">
              <label
                htmlFor="runner-delay-input"
                className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]"
              >
                Delay
              </label>
              <div className="flex h-9 items-center rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 focus-within:border-[var(--vz-primary-brand)]">
                <input
                  id="runner-delay-input"
                  type="number"
                  min={0}
                  value={delayMs}
                  onChange={(e) => setDelayMs(Math.max(0, Number(e.target.value)))}
                  className="vz-no-spin w-full min-w-0 bg-transparent font-mono text-xs font-semibold tabular-nums text-[var(--vz-text-primary)] outline-none"
                />
                <span className="ml-1.5 shrink-0 font-mono text-[11px] font-medium text-[var(--vz-text-muted)]">
                  ms
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]">
                Data File
              </span>
              <button
                type="button"
                onClick={() => setDataDrawerOpen((v) => !v)}
                className={`inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3.5 text-xs font-semibold transition-colors ${
                  dataDrawerOpen || iterationDataRaw.trim()
                    ? "border-[var(--vz-primary-brand)] bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                    : "border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)] hover:border-[var(--vz-primary-brand)] hover:text-[var(--vz-text-primary)]"
                }`}
              >
                <Database className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>CSV / JSON</span>
              </button>
            </div>
          </div>
        </article>

        {dataDrawerOpen && (
          <div className="vz-card flex flex-col gap-2 rounded-[20px] p-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--vz-text-primary)]">
                Iteration Data (CSV or JSON Array)
              </span>
              <span className="text-[11px] text-[var(--vz-text-muted)]">
                Overrides Iterations count; accessible as {"{{column}}"} &amp; vz.iterationData
              </span>
            </div>
            <textarea
              aria-label="Iteration data CSV or JSON"
              rows={3}
              value={iterationDataRaw}
              onChange={(e) => setIterationDataRaw(e.target.value)}
              placeholder={'userId,role\n101,maintainer\n102,developer'}
              className="w-full resize-none rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--vz-primary-brand)] focus:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]"
            />
          </div>
        )}

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-2 gap-1 lg:grid-cols-4">
          {[
            {
              label: "Total Requests",
              val: String(results.length),
              icon: Layers,
              bg: "var(--vz-primary-soft)",
              fg: "var(--vz-primary)",
            },
            {
              label: "Passed / Failed",
              val: `${selectedRun?.passedTests ?? 0} / ${selectedRun?.failedTests ?? 0}`,
              icon: CheckCircle2,
              bg: "var(--vz-success-bg)",
              fg: "var(--vz-success-fg)",
            },
            {
              label: "Avg Duration",
              val: `${avgDuration}ms`,
              icon: Gauge,
              bg: "var(--vz-primary-soft)",
              fg: "var(--vz-primary)",
            },
            {
              label: "Total Time",
              val: `${selectedRun?.durationMs ?? 0}ms`,
              icon: Timer,
              bg: "var(--vz-surface-subtle)",
              fg: "var(--vz-text-secondary)",
            },
          ].map(({ label, val, icon: Icon, bg, fg }) => (
            <div
              key={label}
              className="vz-card flex items-center justify-between gap-2.5 rounded-[20px] p-2.5"
            >
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-[var(--vz-text-muted)]">{label}</span>
                <span
                  className="font-mono text-lg font-bold tabular-nums"
                  style={{ color: label === "Total Requests" || label === "Total Time" ? "var(--vz-text-primary)" : fg }}
                >
                  {val}
                </span>
              </div>
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: bg, color: fg }}
              >
                <Icon className="h-4 w-4" strokeWidth={1.75} />
              </div>
            </div>
          ))}
        </div>

        {/* Split Execution List + Step Assertion Inspector */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-1 overflow-hidden xl:grid-cols-[1.35fr_1fr]">
          <article className="vz-card flex min-h-0 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--vz-border-card)] pb-3">
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ["all", `All (${results.length})`],
                    ["passed", "Passed"],
                    ["failed", "Failed"],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilter(id)}
                    className={`h-8 rounded-xl px-3 text-xs font-semibold ${
                      filter === id
                        ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                        : "bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-[var(--vz-text-muted)]">Click a step to inspect</span>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
              {filteredResults.length === 0 ? (
                <p className="py-6 text-center text-xs text-[var(--vz-text-muted)]">
                  Run a collection to view step-by-step execution results.
                </p>
              ) : (
                filteredResults.map((step, i) => {
                  const active = i === selectedStepIdx;
                  const passedCount = step.tests.filter((t) => t.passed).length;
                  return (
                    <button
                      key={`${step.requestId}-${i}`}
                      type="button"
                      onClick={() => setSelectedStepIdx(i)}
                      className={`flex w-full items-center justify-between gap-3 rounded-2xl p-3 text-left transition-colors ${
                        active
                          ? "bg-[var(--vz-primary-soft)]"
                          : "border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] hover:border-[var(--vz-primary-brand)]"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                          style={methodBadgeStyle(step.method)}
                        >
                          {step.method}
                        </span>
                        <code
                          className={`truncate font-mono text-xs ${
                            active
                              ? "font-semibold text-[var(--vz-primary)]"
                              : "text-[var(--vz-text-primary)]"
                          }`}
                        >
                          {step.requestName}
                        </code>
                      </div>
                      <div className="flex shrink-0 items-center gap-2.5 font-mono text-xs tabular-nums">
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: "var(--vz-success-bg)",
                            color: "var(--vz-success-fg)",
                          }}
                        >
                          {step.status || "ERR"} {step.statusText}
                        </span>
                        <span className="text-[var(--vz-text-secondary)]">{step.durationMs}ms</span>
                        <span style={{ color: "var(--vz-success-fg)" }}>
                          {passedCount}/{step.tests.length}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </article>

          <article className="vz-card flex min-h-0 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5">
            {!selectedStep ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-xs text-[var(--vz-text-muted)]">
                <PingoMascot variant="inspect" size={48} />
                <span>Select an executed step to inspect its assertions.</span>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-[var(--vz-border-card)] pb-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                      style={methodBadgeStyle(selectedStep.method)}
                    >
                      {selectedStep.method}
                    </span>
                    <h2 className="truncate font-mono text-sm font-bold text-[var(--vz-text-primary)]">
                      {selectedStep.requestName}
                    </h2>
                  </div>
                  <span
                    className="shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold"
                    style={{
                      backgroundColor: "var(--vz-success-bg)",
                      color: "var(--vz-success-fg)",
                    }}
                  >
                    {selectedStep.status} · {selectedStep.durationMs}ms
                  </span>
                </div>

                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                  <span className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                    Test Assertions
                  </span>
                  {selectedStep.tests.length === 0 ? (
                    <p className="text-xs text-[var(--vz-text-muted)]">
                      No test assertions defined for this request.
                    </p>
                  ) : (
                    selectedStep.tests.map((t, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 text-xs"
                      >
                        <span className="flex items-center gap-2 truncate font-medium text-[var(--vz-text-primary)]">
                          {t.passed ? (
                            <CheckCircle2
                              className="h-4 w-4 shrink-0"
                              style={{ color: "var(--vz-success-fg)" }}
                              strokeWidth={1.75}
                            />
                          ) : (
                            <XCircle
                              className="h-4 w-4 shrink-0"
                              style={{ color: "var(--vz-danger-fg)" }}
                              strokeWidth={1.75}
                            />
                          )}
                          <span className="truncate">{t.name}</span>
                        </span>
                        <span
                          className="shrink-0 font-mono text-[11px] font-semibold"
                          style={{
                            color: t.passed ? "var(--vz-success-fg)" : "var(--vz-danger-fg)",
                          }}
                        >
                          {t.passed ? "PASS" : "FAIL"}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </article>
        </div>
      </section>
    </main>
  );
}
