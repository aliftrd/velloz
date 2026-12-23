import { useState } from "react";
import { Play } from "lucide-react";
import { isTauriRuntime, runCollection } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { RunnerSummary } from "../../types/velloz";

export function RunnerWorkbench() {
  const { collections, activeWorkspaceId, activeEnvironmentId, addConsoleLog } =
    useWorkbenchStore();
  const [collectionId, setCollectionId] = useState(collections[0]?.id ?? "");
  const [iterations, setIterations] = useState(1);
  const [delayMs, setDelayMs] = useState(0);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<RunnerSummary | null>(null);

  const handleRun = async () => {
    if (!collectionId) return;
    if (!isTauriRuntime()) {
      addConsoleLog("info", "Collection Runner executes via the Tauri desktop backend.");
      return;
    }
    setRunning(true);
    try {
      const res = await runCollection({
        workspaceId: activeWorkspaceId,
        collectionId,
        environmentId: activeEnvironmentId,
        iterations,
        delayMs,
      });
      setSummary(res);
    } catch (e) {
      addConsoleLog("error", e instanceof Error ? e.message : String(e));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 p-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={collectionId}
          onChange={(e) => setCollectionId(e.target.value)}
          className="rounded border-2 border-[var(--vz-ink)] bg-[var(--vz-panel)] px-2.5 py-1.5 font-bold"
        >
          {collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <label className="flex items-center gap-1 font-bold">
          Iterations:
          <input
            type="number"
            min={1}
            value={iterations}
            onChange={(e) => setIterations(Math.max(1, Number(e.target.value)))}
            className="w-16 rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1"
          />
        </label>

        <label className="flex items-center gap-1 font-bold">
          Delay (ms):
          <input
            type="number"
            min={0}
            value={delayMs}
            onChange={(e) => setDelayMs(Math.max(0, Number(e.target.value)))}
            className="w-20 rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1"
          />
        </label>

        <button
          type="button"
          disabled={running || !collectionId}
          onClick={handleRun}
          className="vz-btn flex items-center gap-1 rounded-md bg-[#6EE7B7] px-3 py-1.5 font-black text-[#111111] disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" /> {running ? "Running..." : "Run Collection"}
        </button>
      </div>

      {summary ? (
        <div className="flex-1 overflow-auto rounded border border-[var(--vz-divider)] p-3">
          <div className="mb-2 flex items-center gap-3 font-bold">
            <span>{summary.collectionName}</span>
            <span className="rounded bg-[#6EE7B7] px-1.5 py-0.5 text-[#111111]">
              Passed: {summary.passedTests}
            </span>
            <span className="rounded bg-[#FB7185] px-1.5 py-0.5 text-[#111111]">
              Failed: {summary.failedTests}
            </span>
            <span>{summary.durationMs} ms</span>
          </div>
          {summary.results.map((r, i) => (
            <div key={i} className="flex items-center gap-2 border-t border-[var(--vz-divider)] py-1 font-mono">
              <span className="font-bold">#{r.iteration}</span>
              <span>{r.method}</span>
              <span className="flex-1 truncate">{r.requestName}</span>
              <span>{r.status || "ERR"}</span>
              <span>{r.durationMs}ms</span>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-[var(--vz-muted)]">
          Select a Collection, configure iterations &amp; delay, and click Run Collection.
        </p>
      )}
    </div>
  );
}
