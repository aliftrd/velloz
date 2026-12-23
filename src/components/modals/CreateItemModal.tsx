import { useEffect, useMemo, useState } from "react";
import { FilePlus2, FolderOpen, FolderPlus, Plus, X } from "lucide-react";
import { methodBadgeStyle } from "../../lib/theme";
import { STANDALONE_COLLECTION_ID, isStandaloneCollection } from "../../store/defaults";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { Folder } from "../../types/velloz";

type RequestProtocol = "http" | "graphql" | "websocket" | "sse";

export type CreateItemKind = "collection" | "folder" | "request";

interface CreateItemModalProps {
  open: boolean;
  initialKind?: CreateItemKind;
  initialCollectionId?: string;
  initialFolderId?: string;
  onClose: () => void;
}

const PROTOCOLS: {
  id: RequestProtocol;
  badge: string;
  label: string;
  desc: string;
}[] = [
  { id: "http", badge: "GET", label: "HTTP / REST", desc: "Standard REST endpoint" },
  { id: "graphql", badge: "GQL", label: "GraphQL", desc: "Query & variables editor" },
  { id: "websocket", badge: "WS", label: "WebSocket", desc: "Bidirectional realtime stream" },
  { id: "sse", badge: "SSE", label: "SSE Stream", desc: "Server-Sent Events listener" },
];

function flattenFolders(folders: Folder[], prefix = ""): { id: string; label: string }[] {
  const out: { id: string; label: string }[] = [];
  for (const f of folders) {
    const label = prefix ? `${prefix} / ${f.name}` : f.name;
    out.push({ id: f.id, label });
    out.push(...flattenFolders(f.folders, label));
  }
  return out;
}

export function CreateItemModal({
  open,
  initialKind = "collection",
  initialCollectionId,
  initialFolderId,
  onClose,
}: CreateItemModalProps) {
  const {
    collections,
    createCollection,
    createFolder,
    createRequestInCollection,
    ensureStandaloneCollection,
  } = useWorkbenchStore();

  const regularCollections = useMemo(
    () => collections.filter((c) => !isStandaloneCollection(c)),
    [collections],
  );

  const [kind, setKind] = useState<CreateItemKind>(initialKind);
  const [name, setName] = useState("");
  const [protocol, setProtocol] = useState<RequestProtocol>("http");
  const [targetColId, setTargetColId] = useState<string>("");
  const [targetFolderId, setTargetFolderId] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    setKind(regularCollections.length === 0 ? "collection" : initialKind);
    setName("");
    setProtocol("http");
    setTargetColId(initialCollectionId || regularCollections[0]?.id || STANDALONE_COLLECTION_ID);
    setTargetFolderId(initialFolderId || "");
  }, [open, initialKind, initialCollectionId, initialFolderId, regularCollections]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const selectedCol = useMemo(
    () =>
      targetColId === STANDALONE_COLLECTION_ID
        ? collections.find((c) => isStandaloneCollection(c)) ?? null
        : regularCollections.find((c) => c.id === targetColId) ?? regularCollections[0] ?? null,
    [collections, regularCollections, targetColId],
  );

  const folderOptions = useMemo(
    () => (selectedCol ? flattenFolders(selectedCol.folders) : []),
    [selectedCol],
  );

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (kind === "collection") {
      const colName = name.trim() || "New Collection";
      createCollection(colName);
      onClose();
      return;
    }

    const colId =
      targetColId === STANDALONE_COLLECTION_ID || !selectedCol
        ? ensureStandaloneCollection().id
        : selectedCol.id;

    if (kind === "folder") {
      const folderName = name.trim() || "New Folder";
      createFolder(colId, folderName, targetFolderId || null);
      onClose();
      return;
    }

    createRequestInCollection(
      colId,
      targetFolderId || null,
      protocol,
      name.trim() || undefined,
    );
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create new item"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="vz-modal flex w-full max-w-md flex-col overflow-hidden rounded-[20px]"
      >
        <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              <Plus className="h-4 w-4" strokeWidth={2} />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">Create New</h2>
              <p className="text-xs text-[var(--vz-text-muted)]">
                Add a collection, folder, or multi-protocol request
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close create dialog"
            onClick={onClose}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-col gap-4 p-6 text-xs">
          {/* Type Switcher */}
          <div
            role="tablist"
            aria-label="Item type"
            className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-1"
          >
            {(
              [
                { id: "collection", label: "Collection", icon: FolderOpen, disabled: false },
                { id: "folder", label: "Folder", icon: FolderPlus, disabled: false },
                { id: "request", label: "Request", icon: FilePlus2, disabled: false },
              ] as const
            ).map(({ id, label, icon: Icon, disabled }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={kind === id}
                disabled={disabled}
                onClick={() => setKind(id)}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  kind === id
                    ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                    : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {/* Name Input */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="create-item-name" className="font-semibold text-[var(--vz-text-secondary)]">
              {kind === "collection"
                ? "Collection Name"
                : kind === "folder"
                  ? "Folder Name"
                  : "Request Name"}
            </label>
            <input
              id="create-item-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                kind === "collection"
                  ? "e.g. Payments API"
                  : kind === "folder"
                    ? "e.g. Auth Endpoints"
                    : protocol === "graphql"
                      ? "e.g. GetUserQuery"
                      : protocol === "websocket"
                        ? "e.g. Live Ticker"
                        : protocol === "sse"
                          ? "e.g. Order Events"
                          : "e.g. Login User"
              }
              className="h-9 w-full rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs font-medium text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none focus:border-[var(--vz-primary-brand)]"
            />
          </div>

          {/* Protocol Selector (Request only) */}
          {kind === "request" && (
            <div className="flex flex-col gap-1.5">
              <span className="font-semibold text-[var(--vz-text-secondary)]">Protocol</span>
              <div className="grid grid-cols-2 gap-2">
                {PROTOCOLS.map((p) => {
                  const active = protocol === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setProtocol(p.id)}
                      className={`flex flex-col gap-1 rounded-xl border p-2.5 text-left transition-colors ${
                        active
                          ? "border-[var(--vz-primary-brand)] bg-[var(--vz-primary-soft)]"
                          : "border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] hover:border-[var(--vz-border-subtle)]"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
                          style={methodBadgeStyle(p.badge)}
                        >
                          {p.badge}
                        </span>
                        <span className="font-semibold text-[var(--vz-text-primary)]">
                          {p.label}
                        </span>
                      </div>
                      <span className="text-[11px] text-[var(--vz-text-muted)]">{p.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Location Selectors (Folder & Request) */}
          {kind !== "collection" && (
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="create-item-collection"
                  className="font-semibold text-[var(--vz-text-secondary)]"
                >
                  Collection
                </label>
                <select
                  id="create-item-collection"
                  value={targetColId}
                  onChange={(e) => {
                    setTargetColId(e.target.value);
                    setTargetFolderId("");
                  }}
                  className="h-9 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-2.5 text-xs font-medium text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                >
                  <option value={STANDALONE_COLLECTION_ID}>None (Standalone)</option>
                  {regularCollections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="create-item-folder"
                  className="font-semibold text-[var(--vz-text-secondary)]"
                >
                  Folder (Optional)
                </label>
                <select
                  id="create-item-folder"
                  value={targetFolderId}
                  onChange={(e) => setTargetFolderId(e.target.value)}
                  className="h-9 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-2.5 text-xs font-medium text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                >
                  <option value="">
                    {targetColId === STANDALONE_COLLECTION_ID ? "Sidebar Root" : "Collection Root"}
                  </option>
                  {folderOptions.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="vz-btn-pill h-9 rounded-full px-4 text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
            {kind === "collection"
              ? "Create Collection"
              : kind === "folder"
                ? "Create Folder"
                : "Create Request"}
          </button>
        </div>
      </form>
    </div>
  );
}
