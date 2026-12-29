import { useEffect, useRef, useState } from "react";
import { Download, FolderOpen, UploadCloud, X } from "lucide-react";
import {
  importCurlCommand,
  importOpenApiSpec,
  importPostmanCollectionJson,
  importPostmanEnvironmentJson,
  isTauriRuntime,
} from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { PingoMascot } from "../shared/PingoMascot";

type ImportTab = "file" | "paste" | "url";

export function ImportModal() {
  const {
    importModalOpen,
    setImportModalOpen,
    workspaces,
    activeWorkspaceId,
    openNewTab,
    addCollection,
    addEnvironment,
    addConsoleLog,
  } = useWorkbenchStore();

  const [mode, setMode] = useState<ImportTab>("paste");
  const [raw, setRaw] = useState("");
  const [specUrl, setSpecUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!importModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setImportModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [importModalOpen, setImportModalOpen]);

  if (!importModalOpen) return null;

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);

  const importPayload = async (content: string) => {
    const trimmed = content.trim();
    if (!trimmed) throw new Error("Provide a cURL command, Velloz Collection JSON, or OpenAPI 3.x spec.");

    const isCurl = trimmed.toLowerCase().startsWith("curl");
    const isJson = trimmed.startsWith("{");

    if (!isTauriRuntime()) {
      if (isCurl) {
        const urlMatch = trimmed.match(/https?:\/\/[^\s'"]+/);
        openNewTab("http", "Imported cURL", {
          id: `req-${Date.now()}`,
          name: "Imported cURL",
          method: trimmed.includes("-d ") || trimmed.includes("--data") ? "POST" : "GET",
          url: urlMatch?.[0] ?? "",
          params: [],
          headers: [],
          body: { mode: "none" },
          preRequestScript: "",
          testScript: "",
        });
        return;
      }
      if (isJson) {
        const doc = JSON.parse(trimmed);
        if (doc.values && Array.isArray(doc.values)) {
          addEnvironment({
            id: `env-${Date.now()}`,
            workspaceId: activeWorkspaceId,
            name: doc.name || "Imported Environment",
            revision: 1,
            variables: doc.values.map((v: { key: string; value?: string; enabled?: boolean }, idx: number) => ({
              id: `v-${Date.now()}-${idx}`,
              key: v.key,
              initialValue: v.value ?? "",
              currentValue: v.value ?? "",
              enabled: v.enabled ?? true,
            })),
          });
          return;
        }
      }
      throw new Error("Full Velloz Collection JSON & OpenAPI YAML importer runs via the Tauri desktop backend.");
    }

    if (isCurl) {
      const req = await importCurlCommand(trimmed);
      openNewTab("http", req.name, req);
    } else if (isJson) {
      const doc = JSON.parse(trimmed);
      if (doc.values && Array.isArray(doc.values)) {
        const env = await importPostmanEnvironmentJson(activeWorkspaceId, trimmed);
        addEnvironment(env);
      } else if (doc.openapi || doc.swagger) {
        const col = await importOpenApiSpec(activeWorkspaceId, trimmed);
        addCollection(col);
      } else {
        const col = await importPostmanCollectionJson(activeWorkspaceId, trimmed);
        addCollection(col);
      }
    } else {
      const col = await importOpenApiSpec(activeWorkspaceId, trimmed);
      addCollection(col);
    }
  };

  const handleImport = async () => {
    setError(null);
    setImporting(true);
    try {
      let content = raw;
      if (mode === "url") {
        if (!specUrl.trim()) throw new Error("Enter an OpenAPI / Swagger JSON or YAML URL.");
        const res = await fetch(specUrl.trim());
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching schema URL`);
        content = await res.text();
      }
      await importPayload(content);
      addConsoleLog("info", "Imported into workspace successfully.");
      setRaw("");
      setSpecUrl("");
      setImportModalOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setImporting(false);
    }
  };

  const handleFileChosen = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setRaw(text);
    setMode("paste");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
      onClick={() => setImportModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        onClick={(e) => e.stopPropagation()}
        className="vz-modal flex w-full max-w-[560px] flex-col gap-5 rounded-3xl p-6 text-xs"
      >
        {/* Header with Pingo */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <PingoMascot
              variant="import"
              size={44}
              className="shrink-0 rounded-2xl border border-[var(--vz-border-card)]"
              label="Pingo ready to import"
            />
            <div className="flex flex-col gap-0.5">
              <h2 id="import-title" className="text-lg font-bold text-[var(--vz-text-primary)]">
                Import into Workspace
              </h2>
              <p className="text-xs text-[var(--vz-text-secondary)]">
                Velloz Collection JSON, OpenAPI 3.x, or cURL
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close import dialog"
            onClick={() => setImportModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="inline-flex w-fit items-center gap-1 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-1">
          {(
            [
              ["file", "Upload File"],
              ["paste", "Paste cURL / JSON"],
              ["url", "From URL"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`rounded-xl px-4 py-1 text-xs font-semibold transition-colors ${
                mode === id
                  ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                  : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "file" && (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleFileChosen(e.dataTransfer.files[0]);
            }}
            className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] p-6 text-center"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              <UploadCloud className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-semibold text-[var(--vz-text-primary)]">
                Drop your collection or OpenAPI spec here
              </span>
              <span className="text-xs text-[var(--vz-text-muted)]">
                Supports .json, .yaml, .yml up to 25 MB
              </span>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.yaml,.yml,.txt"
              className="hidden"
              onChange={(e) => void handleFileChosen(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="vz-btn-pill inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--vz-surface)] px-4 text-xs font-semibold"
            >
              <FolderOpen className="h-4 w-4" strokeWidth={1.75} /> Browse Files
            </button>
          </div>
        )}

        {mode === "paste" && (
          <div className="flex flex-col gap-2">
            <label
              htmlFor="curl-input"
              className="text-xs font-semibold text-[var(--vz-text-secondary)]"
            >
              Paste cURL command, Velloz Collection JSON, or OpenAPI YAML/JSON
            </label>
            <textarea
              id="curl-input"
              rows={6}
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              placeholder="curl -X GET https://api.velloz.com/v1/users -H 'Authorization: Bearer ...'"
              className="w-full rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] p-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
            />
          </div>
        )}

        {mode === "url" && (
          <div className="flex flex-col gap-2">
            <label
              htmlFor="spec-url-input"
              className="text-xs font-semibold text-[var(--vz-text-secondary)]"
            >
              OpenAPI / Swagger Schema URL
            </label>
            <input
              id="spec-url-input"
              type="url"
              value={specUrl}
              onChange={(e) => setSpecUrl(e.target.value)}
              placeholder="https://api.velloz.com/openapi.json"
              className="h-10 w-full rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
            />
          </div>
        )}

        {error && (
          <p
            className="rounded-xl px-3 py-2 text-xs font-semibold"
            style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
          >
            {error}
          </p>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--vz-border-card)] pt-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--vz-text-muted)]">Target:</span>
            <span className="rounded-full border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-3 py-1 text-xs font-semibold text-[var(--vz-text-primary)]">
              {activeWorkspace?.name ?? "Default Workspace"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setImportModalOpen(false)}
              className="vz-btn-pill h-9 rounded-xl px-4 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => void handleImport()}
              className="vz-btn-primary inline-flex h-9 items-center gap-2 rounded-xl px-5 text-xs font-semibold disabled:opacity-60"
            >
              <Download className="h-4 w-4" strokeWidth={1.75} />
              <span>{importing ? "Importing..." : "Import Now"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
