import { useEffect, useState } from "react";
import { Plus, Sparkles, Wand2, X } from "lucide-react";
import { runPostbotAssistant, type AiAssistantResult } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { HttpMethod } from "../../types/velloz";
import { PingoMascot } from "../shared/PingoMascot";

const ACTIONS = [
  { id: "write_tests", label: "Write Tests" },
  { id: "fix_response", label: "Fix Response" },
  { id: "visualize", label: "Visualize" },
  { id: "debug", label: "Debug" },
  { id: "explore", label: "Explore" },
] as const;

export function PostbotDrawer() {
  const {
    postbotOpen,
    setPostbotOpen,
    tabs,
    activeTabId,
    responsesByTab,
    updateTabRequest,
    openNewTab,
    addConsoleLog,
  } = useWorkbenchStore();

  const [provider, setProvider] = useState<"smart_local" | "gemini" | "open_ai" | "ollama">(
    "smart_local",
  );
  const [customPrompt, setCustomPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AiAssistantResult | null>(null);

  useEffect(() => {
    if (!postbotOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPostbotOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [postbotOpen, setPostbotOpen]);

  if (!postbotOpen) return null;

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const req = activeTab?.request;
  const activeResponse = activeTab ? responsesByTab[activeTab.id] ?? null : null;

  const runAction = async (action: (typeof ACTIONS)[number]["id"]) => {
    if (!req) return;
    setLoading(true);
    try {
      const res = await runPostbotAssistant({
        action,
        request: req,
        response: activeResponse,
        customPrompt: customPrompt || undefined,
        provider,
      });
      setResult(res);
    } catch (e) {
      addConsoleLog("error", e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const applyPatch = (patch: AiAssistantResult["patches"][number]) => {
    if (!activeTab || !req) return;
    const updates: Partial<typeof req> = {};
    if (patch.setTestScript) updates.testScript = patch.setTestScript;
    if (patch.setPreRequestScript) updates.preRequestScript = patch.setPreRequestScript;
    if (patch.setHeader) {
      const [key, value] = patch.setHeader;
      updates.headers = [
        ...req.headers.filter((h) => h.key.toLowerCase() !== key.toLowerCase()),
        { id: `ai-hdr-${Date.now()}`, key, value, enabled: true },
      ];
    }
    updateTabRequest(activeTab.id, updates);
    addConsoleLog("info", `Postbot applied patch: ${patch.label}`);
  };

  return (
    <aside
      aria-label="Postbot AI Assistant"
      className="vz-modal fixed bottom-4 right-4 top-16 z-40 flex w-[380px] flex-col overflow-hidden rounded-[20px]"
    >
      <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <PingoMascot
            variant="inspect"
            size={32}
            className="rounded-xl border border-[var(--vz-border-card)]"
          />
          <div>
            <span className="flex items-center gap-1.5 text-sm font-bold text-[var(--vz-text-primary)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
              Postbot AI
            </span>
            <p className="text-[11px] text-[var(--vz-text-muted)]">
              Local-first assertions, diagnostics &amp; fixes
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-label="Close Postbot assistant"
          onClick={() => setPostbotOpen(false)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
        >
          <X className="h-4 w-4" strokeWidth={1.75} />
        </button>
      </div>

      <div className="flex flex-col gap-3 border-b border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
        <div className="flex items-center gap-2">
          <select
            aria-label="AI Provider"
            value={provider}
            onChange={(e) => setProvider(e.target.value as typeof provider)}
            className="h-8 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3 text-xs font-semibold text-[var(--vz-text-primary)] outline-none"
          >
            <option value="smart_local">Smart Local</option>
            <option value="gemini">Gemini</option>
            <option value="open_ai">OpenAI</option>
            <option value="ollama">Ollama</option>
          </select>
          <input
            value={customPrompt}
            onChange={(e) => setCustomPrompt(e.target.value)}
            placeholder="Optional instructions..."
            className="h-8 flex-1 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3 text-xs text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
          />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {ACTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={!req || loading}
              onClick={() => void runAction(a.id)}
              className="rounded-full bg-[var(--vz-primary-soft)] px-3 py-1 text-xs font-semibold text-[var(--vz-primary)] transition-colors hover:bg-[var(--vz-primary)] hover:text-[var(--vz-on-primary)] disabled:opacity-50"
            >
              {a.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
        {!req && (
          <p className="text-[var(--vz-text-muted)]">
            Open an HTTP request tab to run Postbot diagnostics and test generation.
          </p>
        )}
        {loading && (
          <div className="flex items-center gap-2 rounded-2xl bg-[var(--vz-primary-soft)] px-3.5 py-2.5 font-semibold text-[var(--vz-primary)]">
            Analyzing request{activeResponse ? ` & ${activeResponse.status} response` : ""}...
          </div>
        )}
        {result && (
          <>
            <div className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-[var(--vz-text-primary)]">{result.title}</h3>
                <span className="rounded-full bg-[var(--vz-primary-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--vz-primary)]">
                  {result.source}
                </span>
              </div>
              <p className="mt-1.5 leading-relaxed text-[var(--vz-text-secondary)]">
                {result.summary}
              </p>
            </div>

            {result.diagnostics.map((d, i) => (
              <div
                key={i}
                className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-3"
              >
                <div className="flex items-center gap-2 font-semibold text-[var(--vz-text-primary)]">
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] uppercase"
                    style={
                      d.severity === "error"
                        ? { backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }
                        : d.severity === "warn"
                          ? {
                              backgroundColor: "var(--vz-warning-bg)",
                              color: "var(--vz-warning-fg)",
                            }
                          : { backgroundColor: "var(--vz-primary-soft)", color: "var(--vz-primary)" }
                    }
                  >
                    {d.severity}
                  </span>
                  <span>{d.title}</span>
                </div>
                <div className="mt-1 text-[var(--vz-text-muted)]">{d.detail}</div>
              </div>
            ))}

            {result.generatedCode && (
              <pre className="max-h-44 overflow-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 font-mono text-[11px] text-[var(--vz-text-primary)]">
                {result.generatedCode}
              </pre>
            )}

            {result.patches.map((p, i) => (
              <button
                key={i}
                type="button"
                onClick={() => applyPatch(p)}
                className="vz-btn-primary flex w-full items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs"
              >
                <Wand2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                {p.label}
              </button>
            ))}

            {result.suggestedEndpoints.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]">
                  Suggested Endpoints
                </div>
                {result.suggestedEndpoints.map((ep, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() =>
                      openNewTab("http", ep.name, {
                        id: `req-exp-${Date.now()}-${i}`,
                        name: ep.name,
                        method: ep.method as HttpMethod,
                        url: ep.url,
                        params: [],
                        headers: [],
                        body: { mode: "none" },
                        preRequestScript: "",
                        testScript: "",
                      })
                    }
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-3 py-2 text-left transition-colors hover:border-[var(--vz-primary-brand)]"
                  >
                    <span className="truncate font-mono text-[11px] text-[var(--vz-text-primary)]">
                      <strong className="text-[var(--vz-primary)]">{ep.method}</strong> {ep.url}
                    </span>
                    <Plus className="h-3.5 w-3.5 shrink-0 text-[var(--vz-primary)]" strokeWidth={1.75} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
