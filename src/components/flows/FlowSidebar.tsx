import {
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Clock,
  Copy,
  Flag,
  GitBranch,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
  Workflow,
} from "lucide-react";
import { isStandaloneCollection } from "../../store/defaults";
import { methodBadgeStyle } from "../../lib/theme";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { FlowNodeKind, Folder, RequestItem } from "../../types/velloz";

export interface PaletteDragItem {
  kind: FlowNodeKind;
  label: string;
  badge?: string;
  collectionId?: string;
  requestId?: string;
  method?: RequestItem["method"];
  url?: string;
}

interface FlowSidebarProps {
  onStartPaletteDrag: (
    e: ReactPointerEvent | ReactMouseEvent,
    item: PaletteDragItem,
  ) => void;
  onQuickAddItem: (item: PaletteDragItem) => void;
}

const LOGIC_NODES: { kind: FlowNodeKind; label: string; icon: typeof Play; desc: string }[] = [
  { kind: "start", label: "Start", icon: Play, desc: "Trigger entry point" },
  { kind: "request", label: "Request", icon: Send, desc: "Custom HTTP step" },
  { kind: "extract", label: "Extract", icon: Sparkles, desc: "Pull JSON to {{var}}" },
  { kind: "condition", label: "Condition", icon: GitBranch, desc: "True / False branch" },
  { kind: "delay", label: "Delay", icon: Clock, desc: "Wait before next step" },
  { kind: "output", label: "Output", icon: Flag, desc: "Log final result" },
];

function collectRequestsFromFolders(
  folders: Folder[],
  collectionName: string,
  collectionId: string,
): { req: RequestItem; colId: string; path: string }[] {
  const out: { req: RequestItem; colId: string; path: string }[] = [];
  const walk = (node: Folder, prefix: string) => {
    const nextPrefix = prefix ? `${prefix} / ${node.name}` : node.name;
    for (const r of node.requests) {
      out.push({ req: r, colId: collectionId, path: nextPrefix });
    }
    for (const sub of node.folders) {
      walk(sub, nextPrefix);
    }
  };
  for (const f of folders) walk(f, collectionName);
  return out;
}

export function FlowSidebar({ onStartPaletteDrag, onQuickAddItem }: FlowSidebarProps) {
  const {
    flows,
    activeFlowId,
    collections,
    sidebarWidth,
    setActiveFlow,
    createFlow,
    renameFlow,
    duplicateFlow,
    deleteFlow,
    requestConfirm,
  } = useWorkbenchStore();

  const [reqFilter, setReqFilter] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const q = reqFilter.trim().toLowerCase();
  const allRequests: { req: RequestItem; colId: string; path: string }[] = [];
  for (const col of collections) {
    const label = isStandaloneCollection(col) ? "Standalone" : col.name;
    for (const r of col.requests) {
      allRequests.push({ req: r, colId: col.id, path: label });
    }
    allRequests.push(...collectRequestsFromFolders(col.folders, label, col.id));
  }
  const filteredRequests = allRequests.filter(
    (entry) =>
      !q ||
      entry.req.name.toLowerCase().includes(q) ||
      entry.req.url.toLowerCase().includes(q) ||
      entry.req.method.toLowerCase().includes(q) ||
      entry.path.toLowerCase().includes(q),
  );

  const badgeForReq = (r: RequestItem) => {
    if (r.protocol === "graphql") return "GQL";
    if (r.protocol === "websocket") return "WS";
    if (r.protocol === "sse") return "SSE";
    return r.method;
  };

  return (
    <aside
      aria-label="Flows Explorer"
      style={{ width: `${sidebarWidth}px` }}
      className="vz-card-subtle flex min-h-0 shrink-0 flex-col gap-2 overflow-hidden rounded-[20px] p-2.5"
    >
      {/* Flows List */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">Flows</h2>
          <button
            type="button"
            aria-label="Create new flow"
            title="New Flow"
            onClick={() => createFlow(`Flow ${flows.length + 1}`)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)] transition-colors hover:bg-[var(--vz-primary)] hover:text-[var(--vz-on-primary)]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </div>

        <div className="flex max-h-36 flex-col gap-0.5 overflow-y-auto pr-1">
          {flows.length === 0 ? (
            <button
              type="button"
              onClick={() => createFlow("My First Flow")}
              className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3 py-2.5 text-xs font-semibold text-[var(--vz-primary)] hover:bg-[var(--vz-primary-soft)]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              New Flow
            </button>
          ) : (
            flows.map((flow) => {
              const active = flow.id === activeFlowId;
              const isRenaming = renamingId === flow.id;
              return (
                <div
                  key={flow.id}
                  className={`group flex items-center justify-between gap-1 rounded-xl px-2 py-1.5 text-xs transition-colors ${
                    active
                      ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                      : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-text-primary)]"
                  }`}
                >
                  {isRenaming ? (
                    <input
                      autoFocus
                      aria-label={`Rename flow ${flow.name}`}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onBlur={() => {
                        if (renameDraft.trim()) renameFlow(flow.id, renameDraft);
                        setRenamingId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          if (renameDraft.trim()) renameFlow(flow.id, renameDraft);
                          setRenamingId(null);
                        }
                        if (e.key === "Escape") setRenamingId(null);
                      }}
                      className="h-6 min-w-0 flex-1 rounded-md border border-[var(--vz-primary-brand)] bg-[var(--vz-surface)] px-1.5 text-xs font-semibold text-[var(--vz-text-primary)] outline-none"
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveFlow(flow.id)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-semibold"
                    >
                      <Workflow className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                      <span className="truncate">{flow.name}</span>
                    </button>
                  )}
                  {!isRenaming && (
                    <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex">
                      <button
                        type="button"
                        aria-label={`Rename flow ${flow.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingId(flow.id);
                          setRenameDraft(flow.name);
                        }}
                        className="rounded-md p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-primary)]"
                      >
                        <Pencil className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Duplicate flow ${flow.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          duplicateFlow(flow.id);
                        }}
                        className="rounded-md p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-primary)]"
                      >
                        <Copy className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete flow ${flow.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          requestConfirm({
                            title: `Delete flow "${flow.name}"?`,
                            message: "This flow graph and its wire connections will be permanently deleted.",
                            confirmLabel: "Delete",
                            onConfirm: () => deleteFlow(flow.id),
                          });
                        }}
                        className="rounded-md p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
                      >
                        <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <div className="border-t border-[var(--vz-border-card)]" />

      {/* Logic & Utility Nodes */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--vz-text-muted)]">
          Nodes (drag or click)
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {LOGIC_NODES.map(({ kind, label, icon: Icon, desc }) => {
            const item: PaletteDragItem = { kind, label };
            return (
              <button
                key={kind}
                type="button"
                title={desc}
                onPointerDown={(e) => onStartPaletteDrag(e, item)}
                onMouseDown={(e) => onStartPaletteDrag(e, item)}
                onClick={() => onQuickAddItem(item)}
                className="flex touch-none select-none items-center gap-1.5 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-2.5 py-2 text-left text-[11px] font-semibold text-[var(--vz-text-primary)] transition-colors hover:border-[var(--vz-primary-brand)] hover:bg-[var(--vz-primary-soft)] hover:text-[var(--vz-primary)]"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="border-t border-[var(--vz-border-card)]" />

      {/* Saved Requests Palette */}
      <div className="flex min-h-0 flex-1 flex-col gap-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--vz-text-muted)]">
          Requests Palette
        </span>
        <div className="flex h-8 shrink-0 items-center gap-2 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-2.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-[var(--vz-text-muted)]" strokeWidth={1.75} />
          <input
            type="search"
            aria-label="Filter palette requests"
            value={reqFilter}
            onChange={(e) => setReqFilter(e.target.value)}
            placeholder="Search requests..."
            className="w-full bg-transparent text-xs text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none"
          />
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1">
          {filteredRequests.length === 0 ? (
            <p className="rounded-xl bg-[var(--vz-surface)] p-3 text-center text-[11px] text-[var(--vz-text-muted)]">
              No saved requests found.
            </p>
          ) : (
            filteredRequests.map(({ req, colId, path }) => {
              const badge = badgeForReq(req);
              const item: PaletteDragItem = {
                kind: "request",
                label: req.name,
                badge,
                collectionId: colId,
                requestId: req.id,
                method: req.method,
                url: req.url,
              };
              return (
                <button
                  key={`${colId}-${req.id}`}
                  type="button"
                  onPointerDown={(e) => onStartPaletteDrag(e, item)}
                  onMouseDown={(e) => onStartPaletteDrag(e, item)}
                  onClick={() => onQuickAddItem(item)}
                  className="flex touch-none select-none flex-col gap-0.5 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-2.5 py-1.5 text-left transition-colors hover:border-[var(--vz-primary-brand)] hover:bg-[var(--vz-primary-soft)]"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9px] font-bold"
                      style={methodBadgeStyle(badge)}
                    >
                      {badge}
                    </span>
                    <span className="truncate text-xs font-semibold text-[var(--vz-text-primary)]">
                      {req.name}
                    </span>
                  </div>
                  <span className="truncate text-[10px] text-[var(--vz-text-muted)]">{path}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </aside>
  );
}
