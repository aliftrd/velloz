import { useState } from "react";
import { Plus, Sparkles, Wand2, X } from "lucide-react";
import { runPostbotAssistant, type AiAssistantResult } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { HttpMethod } from "../../types/velloz";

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

  if (!postbotOpen) return null;

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const req = activeTab?.request;

  const runAction = async (action: (typeof ACTIONS)[number]["id"]) => {
    if (!req) return;
    setLoading(true);
    try {
      const res = await runPostbotAssistant({
        action,
        request: req,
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
    <aside className="vz-panel fixed bottom-3 right-3 top-16 z-40 flex w-96 flex-col gap-2.5 overflow-hidden rounded-md p-4 text-xs">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-black uppercase">
          <Sparkles className="h-4 w-4" /> Postbot AI
        </span>
        <button type="button" onClick={() => setPostbotOpen(false)}>
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <select
          value={provider}
          onChange={(e) => setProvider(e.target.value as typeof provider)}
          className="rounded border border-[var(--vz-ink)] bg-[var(--vz-panel)] px-2 py-1 font-bold"
        >
          <option value="smart_local">Smart Local (Offline)</option>
          <option value="gemini">Gemini</option>
          <option value="open_ai">OpenAI</option>
          <option value="ollama">Ollama (Local)</option>
        </select>
        <input
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          placeholder="Optional instructions..."
          className="flex-1 rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 outline-none"
        />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {ACTIONS.map((a) => (
          <button
            key={a.id}
            type="button"
            disabled={!req || loading}
            onClick={() => void runAction(a.id)}
            className="vz-btn rounded bg-[#F9A8D4] px-2 py-1 font-black text-[#111111] disabled:opacity-50"
          >
            {a.label}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto border-t border-[var(--vz-divider)] pt-2">
        {!req && <p className="text-[var(--vz-muted)]">Open an HTTP request tab to use Postbot.</p>}
        {loading && <p className="font-bold">Analyzing request...</p>}
        {result && (
          <>
            <div>
              <div className="flex items-center justify-between">
                <h3 className="font-black">{result.title}</h3>
                <span className="rounded bg-[#C4B5FD] px-1.5 py-0.5 text-[10px] font-black text-[#111111]">
                  {result.source}
                </span>
              </div>
              <p className="mt-1 text-[var(--vz-muted)]">{result.summary}</p>
            </div>

            {result.diagnostics.map((d, i) => (
              <div key={i} className="rounded border border-[var(--vz-divider)] p-2">
                <div className="font-bold">
                  [{d.severity.toUpperCase()}] {d.title}
                </div>
                <div className="text-[var(--vz-muted)]">{d.detail}</div>
              </div>
            ))}

            {result.generatedCode && (
              <pre className="max-h-40 overflow-auto rounded border border-[var(--vz-divider)] bg-black/5 p-2 font-mono text-[11px]">
                {result.generatedCode}
              </pre>
            )}

            {result.patches.map((p, i) => (
              <button
                key={i}
                type="button"
                onClick={() => applyPatch(p)}
                className="vz-btn flex w-full items-center justify-center gap-1.5 rounded bg-[#6EE7B7] px-2.5 py-1.5 font-black text-[#111111]"
              >
                <Wand2 className="h-3.5 w-3.5" /> {p.label}
              </button>
            ))}

            {result.suggestedEndpoints.length > 0 && (
              <div className="space-y-1">
                <div className="font-black uppercase">Suggested Endpoints</div>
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
                    className="flex w-full items-center justify-between rounded border border-[var(--vz-divider)] p-1.5 text-left hover:border-[var(--vz-ink)]"
                  >
                    <span className="truncate font-mono">
                      <strong>{ep.method}</strong> {ep.url}
                    </span>
                    <Plus className="h-3.5 w-3.5 shrink-0" />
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
