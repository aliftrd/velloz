import { useEffect, useState } from "react";
import { Check, Code2, Copy, X } from "lucide-react";
import { generateCodeSnippet } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

const TARGETS = [
  { id: "curl", label: "cURL" },
  { id: "go", label: "Go" },
  { id: "js-fetch", label: "JS Fetch" },
  { id: "nodejs-axios", label: "Node Axios" },
  { id: "python", label: "Python" },
  { id: "powershell", label: "PowerShell" },
  { id: "dart", label: "Dart (Dio)" },
  { id: "rust-reqwest", label: "Rust (reqwest)" },
];

export function CodeGenModal() {
  const { codeGenModalOpen, setCodeGenModalOpen, tabs, activeTabId, getActiveEnvMap } =
    useWorkbenchStore();
  const [target, setTarget] = useState("curl");
  const [snippet, setSnippet] = useState("");
  const [copied, setCopied] = useState(false);

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const req = activeTab?.request;

  useEffect(() => {
    if (!codeGenModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCodeGenModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [codeGenModalOpen, setCodeGenModalOpen]);

  useEffect(() => {
    if (!codeGenModalOpen || !req) return;
    let active = true;
    void generateCodeSnippet(req, target, getActiveEnvMap())
      .then((code) => {
        if (active) setSnippet(code);
      })
      .catch((err) => {
        if (active) setSnippet(String(err));
      });
    return () => {
      active = false;
    };
  }, [codeGenModalOpen, req, target, getActiveEnvMap]);

  if (!codeGenModalOpen) return null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Code Snippet Generator"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCodeGenModalOpen(false);
      }}
    >
      <div className="vz-modal flex w-full max-w-2xl flex-col overflow-hidden rounded-[20px]">
        <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              <Code2 className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">
                Code Snippet Generator
              </h2>
              <p className="text-xs text-[var(--vz-text-muted)]">
                Export active request with resolved environment variables
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close code generator"
            onClick={() => setCodeGenModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-6">
          <div className="flex flex-wrap gap-1.5">
            {TARGETS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTarget(t.id)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                  target === t.id
                    ? "bg-[var(--vz-primary)] text-[var(--vz-on-primary)]"
                    : "border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <pre className="max-h-80 overflow-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4 font-mono text-xs leading-relaxed text-[var(--vz-text-primary)] whitespace-pre-wrap">
            {req
              ? snippet || "Generating code snippet..."
              : "Open an HTTP request tab to generate a code snippet."}
          </pre>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-6 py-3.5">
          <span className="text-xs font-medium text-[var(--vz-text-muted)]">
            Target: {TARGETS.find((t) => t.id === target)?.label}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setCodeGenModalOpen(false)}
              className="vz-btn-pill h-9 px-4 text-xs"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!req || !snippet}
              onClick={copyCode}
              className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs disabled:opacity-50"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" strokeWidth={2} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              {copied ? "Copied!" : "Copy Snippet"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
