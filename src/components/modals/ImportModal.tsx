import { useState } from "react";
import { X } from "lucide-react";
import {
  importCurlCommand,
  importOpenApiSpec,
  importPostmanCollectionJson,
  importPostmanEnvironmentJson,
  isTauriRuntime,
} from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

type ImportKind = "curl" | "postman_collection" | "postman_environment" | "openapi";

export function ImportModal() {
  const {
    importModalOpen,
    setImportModalOpen,
    activeWorkspaceId,
    openNewTab,
    addCollection,
    addEnvironment,
    addConsoleLog,
  } = useWorkbenchStore();

  const [kind, setKind] = useState<ImportKind>("curl");
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!importModalOpen) return null;

  const handleImport = async () => {
    setError(null);
    if (!raw.trim()) {
      setError("Paste a cURL command, Postman JSON, or OpenAPI 3.x spec.");
      return;
    }
    try {
      if (!isTauriRuntime()) {
        if (kind === "curl") {
          const urlMatch = raw.match(/https?:\/\/[^\s'"]+/);
          openNewTab("http", "Imported cURL", {
            id: `req-${Date.now()}`,
            name: "Imported cURL",
            method: raw.includes("-d ") || raw.includes("--data") ? "POST" : "GET",
            url: urlMatch?.[0] ?? "",
            params: [],
            headers: [],
            body: { mode: "none" },
            preRequestScript: "",
            testScript: "",
          });
          setImportModalOpen(false);
          setRaw("");
          return;
        }
        throw new Error("Full Postman/OpenAPI importer runs via the Tauri desktop backend.");
      }

      if (kind === "curl") {
        const req = await importCurlCommand(raw);
        openNewTab("http", req.name, req);
      } else if (kind === "postman_collection") {
        const col = await importPostmanCollectionJson(activeWorkspaceId, raw);
        addCollection(col);
      } else if (kind === "postman_environment") {
        const env = await importPostmanEnvironmentJson(activeWorkspaceId, raw);
        addEnvironment(env);
      } else {
        const col = await importOpenApiSpec(activeWorkspaceId, raw);
        addCollection(col);
      }

      addConsoleLog("info", `Imported ${kind} successfully.`);
      setRaw("");
      setImportModalOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div className="vz-panel flex w-full max-w-xl flex-col gap-3 rounded-md p-4 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase">Import into Velloz</h2>
          <button type="button" onClick={() => setImportModalOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 font-bold">
          {(
            [
              ["curl", "cURL"],
              ["postman_collection", "Postman v2.1"],
              ["postman_environment", "Postman Env"],
              ["openapi", "OpenAPI 3.x"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setKind(id)}
              className={`rounded border px-2.5 py-1 ${
                kind === id
                  ? "border-[var(--vz-ink)] bg-[#FDE047] text-[#111111]"
                  : "border-[var(--vz-divider)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <textarea
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          rows={10}
          placeholder="Paste raw cURL, Postman JSON, or OpenAPI JSON/YAML here..."
          className="w-full rounded border border-[var(--vz-divider)] bg-transparent p-2 font-mono outline-none focus:border-[var(--vz-ink)]"
        />

        {error && <p className="font-bold text-[#FB7185]">{error}</p>}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setImportModalOpen(false)}
            className="vz-btn rounded-md bg-[var(--vz-panel)] px-3 py-1.5 font-bold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleImport}
            className="vz-btn rounded-md bg-[#6EE7B7] px-3.5 py-1.5 font-black text-[#111111]"
          >
            Import
          </button>
        </div>
      </div>
    </div>
  );
}
