import { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";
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
      setTimeout(() => setCopied(false), 1200);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div className="vz-panel flex w-full max-w-2xl flex-col gap-3 rounded-md p-4 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase">Code Snippet Generator</h2>
          <button type="button" onClick={() => setCodeGenModalOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 font-bold">
          {TARGETS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTarget(t.id)}
              className={`rounded border px-2 py-1 ${
                target === t.id
                  ? "border-[var(--vz-ink)] bg-[#5CE1E6] text-[#111111]"
                  : "border-[var(--vz-divider)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <pre className="max-h-80 overflow-auto rounded border border-[var(--vz-divider)] bg-black/5 p-3 font-mono whitespace-pre-wrap">
          {snippet || "Open an HTTP request tab to generate a code snippet."}
        </pre>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={copyCode}
            className="vz-btn flex items-center gap-1.5 rounded-md bg-[#FDE047] px-3 py-1.5 font-black text-[#111111]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied!" : "Copy Snippet"}
          </button>
        </div>
      </div>
    </div>
  );
}
