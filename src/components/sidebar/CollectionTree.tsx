import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Copy,
  FilePlus2,
  Filter,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  FolderUp,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { methodBadgeStyle } from "../../lib/theme";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { Collection, Folder, RequestItem } from "../../types/velloz";
import { PingoMascot } from "../shared/PingoMascot";

type DragPayload =
  | { kind: "collection"; colId: string; id: string; label: string; inFolder?: false }
  | { kind: "folder"; colId: string; id: string; label: string; inFolder: boolean }
  | { kind: "request"; colId: string; id: string; label: string; badge: string; inFolder: boolean };

type DropIndicator = {
  targetKind: "collection" | "collection-root" | "folder" | "request";
  targetColId: string;
  targetId: string;
  position: "before" | "after" | "inside";
};

type RenameTarget = {
  kind: "collection" | "folder" | "request";
  colId: string;
  id: string;
};

type ContextMenuState = {
  kind: "collection" | "folder" | "request";
  colId: string;
  itemId: string;
  itemName: string;
  inFolder?: boolean;
  x: number;
  y: number;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
};

export function CollectionTree() {
  const {
    collections,
    expandedCols,
    expandedFolders,
    tabs,
    activeTabId,
    sidebarWidth,
    toggleExpandedCol,
    toggleExpandedFolder,
    collapseAllTree,
    openOrFocusRequestTab,
    createCollection,
    renameCollection,
    reorderCollection,
    duplicateCollection,
    deleteCollection,
    createFolder,
    renameFolder,
    duplicateFolder,
    deleteFolder,
    reorderFolder,
    moveFolderStep,
    createRequestInCollection,
    renameRequest,
    duplicateRequest,
    deleteRequestFromCollection,
    reorderRequest,
    moveRequestToFolder,
    moveRequestStep,
    requestConfirm,
  } = useWorkbenchStore();

  const confirmDeleteCollection = (colId: string, name: string) => {
    requestConfirm({
      title: `Delete "${name}"?`,
      message: "This will permanently remove the collection and all folders and requests inside it.",
      confirmLabel: "Delete",
      onConfirm: () => deleteCollection(colId),
    });
  };

  const confirmDeleteFolder = (colId: string, folderId: string, name: string) => {
    requestConfirm({
      title: `Delete folder "${name}"?`,
      message: "All requests and subfolders inside this folder will be permanently deleted.",
      confirmLabel: "Delete",
      onConfirm: () => deleteFolder(colId, folderId),
    });
  };

  const confirmDeleteRequest = (colId: string, reqId: string, name: string) => {
    requestConfirm({
      title: `Delete request "${name}"?`,
      message: "This request will be removed from the collection and cannot be undone.",
      confirmLabel: "Delete",
      onConfirm: () => deleteRequestFromCollection(colId, reqId),
    });
  };

  const [filter, setFilter] = useState("");
  const [creatingCol, setCreatingCol] = useState(false);
  const [newColName, setNewColName] = useState("");
  const [creatingFolderTarget, setCreatingFolderTarget] = useState<{
    colId: string;
    parentFolderId: string | null;
  } | null>(null);
  const [newFolderName, setNewFolderName] = useState("");
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  // Pure PointerEvent Drag-and-Drop (100% reliable in macOS Tauri WKWebView + browsers)
  const [activeDrag, setActiveDrag] = useState<{
    payload: DragPayload;
    x: number;
    y: number;
  } | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DropIndicator | null>(null);
  const pendingDragRef = useRef<{
    payload: DragPayload;
    startX: number;
    startY: number;
    started: boolean;
  } | null>(null);
  const dropIndicatorRef = useRef<DropIndicator | null>(null);
  const suppressClickRef = useRef(false);

  const [menu, setMenu] = useState<ContextMenuState | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    window.addEventListener("click", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useEffect(() => {
    const computeDropTarget = (
      payload: DragPayload,
      clientX: number,
      clientY: number,
    ): DropIndicator | null => {
      const els = document.elementsFromPoint(clientX, clientY);
      const rowEl = els.find((el) => el.hasAttribute("data-tree-kind")) as HTMLElement | undefined;
      if (!rowEl) return null;

      const targetKind = rowEl.dataset.treeKind as
        | "collection"
        | "collection-root"
        | "folder"
        | "request"
        | undefined;
      const targetColId = rowEl.dataset.treeCol;
      const targetId = rowEl.dataset.treeId;
      if (!targetKind || !targetColId || !targetId) return null;

      // Ignore dropping onto itself
      if (payload.kind === targetKind && payload.id === targetId) return null;

      const rect = rowEl.getBoundingClientRect();
      const ratio = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;

      // Collection dragging -> reorder collections before/after
      if (payload.kind === "collection") {
        if (targetKind !== "collection") return null;
        return {
          targetKind: "collection",
          targetColId,
          targetId,
          position: ratio < 0.5 ? "before" : "after",
        };
      }

      // Folder or Request dragging stays within its parent collection
      if (payload.colId !== targetColId) return null;

      if (payload.kind === "folder") {
        if (targetKind === "collection" || targetKind === "collection-root") {
          return { targetKind, targetColId, targetId, position: "inside" };
        }
        if (targetKind === "folder") {
          const position: "before" | "after" | "inside" =
            ratio < 0.3 ? "before" : ratio > 0.7 ? "after" : "inside";
          return { targetKind: "folder", targetColId, targetId, position };
        }
        return null;
      }

      // Request dragging
      if (targetKind === "request") {
        return {
          targetKind: "request",
          targetColId,
          targetId,
          position: ratio < 0.5 ? "before" : "after",
        };
      }
      if (targetKind === "folder") {
        return { targetKind: "folder", targetColId, targetId, position: "inside" };
      }
      if (targetKind === "collection" || targetKind === "collection-root") {
        return { targetKind, targetColId, targetId, position: "inside" };
      }
      return null;
    };

    const onPointerMove = (e: PointerEvent) => {
      const pending = pendingDragRef.current;
      if (!pending) return;

      if (!pending.started) {
        const dx = e.clientX - pending.startX;
        const dy = e.clientY - pending.startY;
        if (Math.hypot(dx, dy) < 5) return;
        pending.started = true;
        setMenu(null);
      }

      setActiveDrag({ payload: pending.payload, x: e.clientX, y: e.clientY });
      const nextDrop = computeDropTarget(pending.payload, e.clientX, e.clientY);
      dropIndicatorRef.current = nextDrop;
      setDropIndicator(nextDrop);
    };

    const onPointerUp = () => {
      const pending = pendingDragRef.current;
      if (!pending) return;

      const indicator = dropIndicatorRef.current;
      if (pending.started) {
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);

        if (indicator) {
          const { payload } = pending;
          if (payload.kind === "collection" && indicator.targetKind === "collection") {
            reorderCollection(
              payload.id,
              indicator.targetId,
              indicator.position === "before" ? "before" : "after",
            );
          } else if (payload.kind === "folder") {
            if (indicator.targetKind === "collection" || indicator.targetKind === "collection-root") {
              reorderFolder(payload.colId, payload.id, null, "inside");
            } else if (indicator.targetKind === "folder") {
              reorderFolder(payload.colId, payload.id, indicator.targetId, indicator.position);
            }
          } else if (payload.kind === "request") {
            if (indicator.targetKind === "request") {
              reorderRequest(
                payload.colId,
                payload.id,
                indicator.targetId,
                indicator.position === "before" ? "before" : "after",
              );
            } else if (indicator.targetKind === "folder") {
              moveRequestToFolder(payload.colId, payload.id, indicator.targetId);
            } else if (
              indicator.targetKind === "collection" ||
              indicator.targetKind === "collection-root"
            ) {
              moveRequestToFolder(payload.colId, payload.id, null);
            }
          }
        }
      }

      pendingDragRef.current = null;
      dropIndicatorRef.current = null;
      setActiveDrag(null);
      setDropIndicator(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [reorderCollection, reorderFolder, reorderRequest, moveRequestToFolder]);

  const beginPointerDrag = (e: ReactPointerEvent, payload: DragPayload) => {
    if (e.button !== 0 || renameTarget) return;
    if ((e.target as HTMLElement).closest("input, [data-no-drag]")) return;
    pendingDragRef.current = {
      payload,
      startX: e.clientX,
      startY: e.clientY,
      started: false,
    };
  };

  const startRename = (target: RenameTarget, currentName: string) => {
    setRenameTarget(target);
    setRenameDraft(currentName);
    setMenu(null);
  };

  const commitRename = () => {
    if (renameTarget && renameDraft.trim()) {
      if (renameTarget.kind === "collection") {
        renameCollection(renameTarget.colId, renameDraft);
      } else if (renameTarget.kind === "folder") {
        renameFolder(renameTarget.colId, renameTarget.id, renameDraft);
      } else {
        renameRequest(renameTarget.colId, renameTarget.id, renameDraft);
      }
    }
    setRenameTarget(null);
  };

  const q = filter.trim().toLowerCase();
  const activeTab = tabs.find((t) => t.id === activeTabId);

  const reqMatches = (r: RequestItem) =>
    !q ||
    r.name.toLowerCase().includes(q) ||
    r.url.toLowerCase().includes(q) ||
    r.method.toLowerCase().includes(q) ||
    (r.protocol ?? "").toLowerCase().includes(q);

  const folderHasMatch = (f: Folder): boolean =>
    !q ||
    f.name.toLowerCase().includes(q) ||
    f.requests.some(reqMatches) ||
    f.folders.some(folderHasMatch);

  const badgeForReq = (r: RequestItem) => {
    if (r.protocol === "graphql") return "GQL";
    if (r.protocol === "websocket") return "WS";
    if (r.protocol === "sse") return "SSE";
    return r.method;
  };

  const openContextMenu = (
    e: ReactMouseEvent,
    state: Omit<ContextMenuState, "x" | "y">,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(e.clientX, window.innerWidth - 200);
    const y = Math.min(e.clientY, window.innerHeight - 250);
    setMenu({ ...state, x: Math.max(8, x), y: Math.max(8, y) });
  };

  const submitNewFolder = (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingFolderTarget && newFolderName.trim()) {
      createFolder(
        creatingFolderTarget.colId,
        newFolderName,
        creatingFolderTarget.parentFolderId,
      );
      setNewFolderName("");
      setCreatingFolderTarget(null);
    }
  };

  const renderNewFolderForm = (colId: string, parentFolderId: string | null) => {
    if (
      !creatingFolderTarget ||
      creatingFolderTarget.colId !== colId ||
      creatingFolderTarget.parentFolderId !== parentFolderId
    ) {
      return null;
    }
    return (
      <form onSubmit={submitNewFolder} className="my-1 flex items-center gap-1.5 pl-4">
        <input
          autoFocus
          aria-label="New folder name"
          value={newFolderName}
          onChange={(e) => setNewFolderName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setCreatingFolderTarget(null);
              setNewFolderName("");
            }
          }}
          placeholder="Folder name..."
          className="h-7 min-w-0 flex-1 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-2.5 text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
        />
        <button
          type="submit"
          className="vz-btn-primary h-7 rounded-full px-2.5 text-[11px] font-semibold"
        >
          Add
        </button>
      </form>
    );
  };

  const renderRequestRow = (
    req: RequestItem,
    colId: string,
    folderId: string | null,
    index: number,
    siblingsCount: number,
  ) => {
    const isActive = activeTab?.entityId === req.id;
    const isRenaming = renameTarget?.kind === "request" && renameTarget.id === req.id;
    const badge = badgeForReq(req);
    const isDragging = activeDrag?.payload.kind === "request" && activeDrag.payload.id === req.id;
    const isDropBefore =
      dropIndicator?.targetKind === "request" &&
      dropIndicator.targetId === req.id &&
      dropIndicator.position === "before";
    const isDropAfter =
      dropIndicator?.targetKind === "request" &&
      dropIndicator.targetId === req.id &&
      dropIndicator.position === "after";

    return (
      <div
        key={req.id}
        data-tree-kind="request"
        data-tree-col={colId}
        data-tree-id={req.id}
        onPointerDown={(e) =>
          beginPointerDrag(e, {
            kind: "request",
            colId,
            id: req.id,
            label: req.name,
            badge,
            inFolder: folderId !== null,
          })
        }
        onContextMenu={(e) =>
          openContextMenu(e, {
            kind: "request",
            colId,
            itemId: req.id,
            itemName: req.name,
            inFolder: folderId !== null,
            canMoveUp: index > 0,
            canMoveDown: index < siblingsCount - 1,
          })
        }
        className={`group relative flex select-none items-center justify-between gap-1 rounded-xl px-1.5 py-1.5 transition-colors duration-150 ${
          isActive
            ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
            : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-text-primary)]"
        } ${isDragging ? "opacity-40" : ""}`}
      >
        {isDropBefore && (
          <div className="pointer-events-none absolute -top-0.5 left-2 right-2 h-0.5 rounded-full bg-[var(--vz-primary-brand)]" />
        )}
        {isDropAfter && (
          <div className="pointer-events-none absolute -bottom-0.5 left-2 right-2 h-0.5 rounded-full bg-[var(--vz-primary-brand)]" />
        )}

        <GripVertical
          className="h-3.5 w-3.5 shrink-0 cursor-grab text-[var(--vz-text-muted)] opacity-0 transition-opacity group-hover:opacity-70 active:cursor-grabbing"
          strokeWidth={1.75}
        />

        {isRenaming ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
              style={methodBadgeStyle(badge)}
            >
              {badge}
            </span>
            <input
              autoFocus
              aria-label={`Rename request ${req.name}`}
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") setRenameTarget(null);
              }}
              className="h-6 min-w-0 flex-1 rounded-md border border-[var(--vz-primary-brand)] bg-[var(--vz-surface)] px-1.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (suppressClickRef.current) return;
              openOrFocusRequestTab(req, colId, folderId);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              startRename({ kind: "request", colId, id: req.id }, req.name);
            }}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span
              className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
              style={methodBadgeStyle(badge)}
            >
              {badge}
            </span>
            <span
              className={`truncate text-xs ${
                badge === "GQL" || badge === "WS" || badge === "SSE"
                  ? "font-medium"
                  : "font-mono font-medium"
              }`}
            >
              {req.name}
            </span>
          </button>
        )}

        {!isRenaming && (
          <div
            data-no-drag
            className="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex"
          >
            <button
              type="button"
              aria-label={`Rename ${req.name}`}
              title="Rename request"
              onClick={(e) => {
                e.stopPropagation();
                startRename({ kind: "request", colId, id: req.id }, req.name);
              }}
              className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-primary-soft)] hover:text-[var(--vz-primary)]"
            >
              <Pencil className="h-3 w-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              aria-label={`Duplicate ${req.name}`}
              title="Duplicate request"
              onClick={(e) => {
                e.stopPropagation();
                duplicateRequest(colId, req.id);
              }}
              className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-primary-soft)] hover:text-[var(--vz-primary)]"
            >
              <Copy className="h-3 w-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              aria-label={`Delete ${req.name}`}
              title="Delete request"
              onClick={(e) => {
                e.stopPropagation();
                confirmDeleteRequest(colId, req.id, req.name);
              }}
              className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
            >
              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              aria-label={`More actions for ${req.name}`}
              title="More actions"
              onClick={(e) =>
                openContextMenu(e, {
                  kind: "request",
                  colId,
                  itemId: req.id,
                  itemName: req.name,
                  inFolder: folderId !== null,
                  canMoveUp: index > 0,
                  canMoveDown: index < siblingsCount - 1,
                })
              }
              className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
            >
              <MoreHorizontal className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderFolder = (
    folder: Folder,
    colId: string,
    index: number,
    siblingsCount: number,
    isNested = false,
  ) => {
    if (q && !folderHasMatch(folder)) return null;
    const isOpen = expandedFolders.includes(folder.id) || Boolean(q);
    const isRenaming = renameTarget?.kind === "folder" && renameTarget.id === folder.id;
    const visibleReqs = folder.requests.filter(reqMatches);
    const isDragging =
      activeDrag?.payload.kind === "folder" && activeDrag.payload.id === folder.id;
    const isDropBefore =
      dropIndicator?.targetKind === "folder" &&
      dropIndicator.targetId === folder.id &&
      dropIndicator.position === "before";
    const isDropAfter =
      dropIndicator?.targetKind === "folder" &&
      dropIndicator.targetId === folder.id &&
      dropIndicator.position === "after";
    const isDropInside =
      dropIndicator?.targetKind === "folder" &&
      dropIndicator.targetId === folder.id &&
      dropIndicator.position === "inside";

    return (
      <div key={folder.id} className="flex flex-col gap-0.5 pl-2">
        <div
          data-tree-kind="folder"
          data-tree-col={colId}
          data-tree-id={folder.id}
          onPointerDown={(e) =>
            beginPointerDrag(e, {
              kind: "folder",
              colId,
              id: folder.id,
              label: folder.name,
              inFolder: isNested,
            })
          }
          onContextMenu={(e) =>
            openContextMenu(e, {
              kind: "folder",
              colId,
              itemId: folder.id,
              itemName: folder.name,
              inFolder: isNested,
              canMoveUp: index > 0,
              canMoveDown: index < siblingsCount - 1,
            })
          }
          className={`group relative flex select-none items-center justify-between gap-1 rounded-xl px-1.5 py-1 transition-colors duration-150 ${
            isDropInside
              ? "bg-[var(--vz-primary-soft)] ring-1 ring-[var(--vz-primary-brand)]"
              : "hover:bg-[var(--vz-surface)]"
          } ${isDragging ? "opacity-40" : ""}`}
        >
          {isDropBefore && (
            <div className="pointer-events-none absolute -top-0.5 left-2 right-2 h-0.5 rounded-full bg-[var(--vz-primary-brand)]" />
          )}
          {isDropAfter && (
            <div className="pointer-events-none absolute -bottom-0.5 left-2 right-2 h-0.5 rounded-full bg-[var(--vz-primary-brand)]" />
          )}

          <GripVertical
            className="h-3.5 w-3.5 shrink-0 cursor-grab text-[var(--vz-text-muted)] opacity-0 transition-opacity group-hover:opacity-70 active:cursor-grabbing"
            strokeWidth={1.75}
          />

          {isRenaming ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {isOpen ? (
                <ChevronDown
                  className="h-3 w-3 shrink-0 text-[var(--vz-text-muted)]"
                  strokeWidth={1.75}
                />
              ) : (
                <ChevronRight
                  className="h-3 w-3 shrink-0 text-[var(--vz-text-muted)]"
                  strokeWidth={1.75}
                />
              )}
              <input
                autoFocus
                aria-label={`Rename folder ${folder.name}`}
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitRename();
                  if (e.key === "Escape") setRenameTarget(null);
                }}
                className="h-6 min-w-0 flex-1 rounded-md border border-[var(--vz-primary-brand)] bg-[var(--vz-surface)] px-1.5 text-xs font-semibold text-[var(--vz-text-primary)] outline-none"
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (suppressClickRef.current) return;
                toggleExpandedFolder(folder.id);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                startRename({ kind: "folder", colId, id: folder.id }, folder.name);
              }}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-semibold text-[var(--vz-text-secondary)] transition-colors hover:text-[var(--vz-text-primary)]"
            >
              {isOpen ? (
                <ChevronDown
                  className="h-3 w-3 shrink-0 text-[var(--vz-text-muted)]"
                  strokeWidth={1.75}
                />
              ) : (
                <ChevronRight
                  className="h-3 w-3 shrink-0 text-[var(--vz-text-muted)]"
                  strokeWidth={1.75}
                />
              )}
              <span className="truncate">{folder.name}</span>
            </button>
          )}

          {!isRenaming && (
            <div
              data-no-drag
              className="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex"
            >
              <button
                type="button"
                aria-label={`Rename folder ${folder.name}`}
                title="Rename folder"
                onClick={(e) => {
                  e.stopPropagation();
                  startRename({ kind: "folder", colId, id: folder.id }, folder.name);
                }}
                className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-primary-soft)] hover:text-[var(--vz-primary)]"
              >
                <Pencil className="h-3 w-3" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label={`Duplicate folder ${folder.name}`}
                title="Duplicate folder"
                onClick={(e) => {
                  e.stopPropagation();
                  duplicateFolder(colId, folder.id);
                }}
                className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-primary-soft)] hover:text-[var(--vz-primary)]"
              >
                <Copy className="h-3 w-3" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label={`Delete folder ${folder.name}`}
                title="Delete folder"
                onClick={(e) => {
                  e.stopPropagation();
                  confirmDeleteFolder(colId, folder.id, folder.name);
                }}
                className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
              >
                <Trash2 className="h-3 w-3" strokeWidth={1.75} />
              </button>
              <button
                type="button"
                aria-label={`More actions for folder ${folder.name}`}
                title="More folder actions"
                onClick={(e) =>
                  openContextMenu(e, {
                    kind: "folder",
                    colId,
                    itemId: folder.id,
                    itemName: folder.name,
                    inFolder: isNested,
                    canMoveUp: index > 0,
                    canMoveDown: index < siblingsCount - 1,
                  })
                }
                className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
              >
                <MoreHorizontal className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>
          )}
        </div>

        {renderNewFolderForm(colId, folder.id)}

        {isOpen && (
          <div className="flex flex-col gap-0.5 pl-2">
            {folder.folders.map((sub, i) =>
              renderFolder(sub, colId, i, folder.folders.length, true),
            )}
            {visibleReqs.map((r, i) =>
              renderRequestRow(r, colId, folder.id, i, folder.requests.length),
            )}
          </div>
        )}
      </div>
    );
  };

  const renderCollectionHeader = (col: Collection, isOpen: boolean) => {
    const isRenaming = renameTarget?.kind === "collection" && renameTarget.id === col.id;
    const isDragging =
      activeDrag?.payload.kind === "collection" && activeDrag.payload.id === col.id;
    const isDropBefore =
      dropIndicator?.targetKind === "collection" &&
      dropIndicator.targetId === col.id &&
      dropIndicator.position === "before";
    const isDropAfter =
      dropIndicator?.targetKind === "collection" &&
      dropIndicator.targetId === col.id &&
      dropIndicator.position === "after";
    const isDropInside =
      dropIndicator?.targetKind === "collection" &&
      dropIndicator.targetId === col.id &&
      dropIndicator.position === "inside";

    return (
      <div
        data-tree-kind="collection"
        data-tree-col={col.id}
        data-tree-id={col.id}
        onPointerDown={(e) =>
          beginPointerDrag(e, { kind: "collection", colId: col.id, id: col.id, label: col.name })
        }
        onContextMenu={(e) =>
          openContextMenu(e, {
            kind: "collection",
            colId: col.id,
            itemId: col.id,
            itemName: col.name,
          })
        }
        className={`group relative flex select-none items-center justify-between gap-1 rounded-xl px-1.5 py-1 transition-colors ${
          isDropInside
            ? "bg-[var(--vz-primary-soft)] ring-1 ring-[var(--vz-primary-brand)]"
            : "hover:bg-[var(--vz-surface)]"
        } ${isDragging ? "opacity-40" : ""}`}
      >
        {isDropBefore && (
          <div className="pointer-events-none absolute -top-0.5 left-2 right-2 h-0.5 rounded-full bg-[var(--vz-primary-brand)]" />
        )}
        {isDropAfter && (
          <div className="pointer-events-none absolute -bottom-0.5 left-2 right-2 h-0.5 rounded-full bg-[var(--vz-primary-brand)]" />
        )}

        <GripVertical
          className="h-3.5 w-3.5 shrink-0 cursor-grab text-[var(--vz-text-muted)] opacity-0 transition-opacity group-hover:opacity-70 active:cursor-grabbing"
          strokeWidth={1.75}
        />

        {isRenaming ? (
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <FolderOpen
              className="h-4 w-4 shrink-0 text-[var(--vz-primary-brand)]"
              strokeWidth={1.75}
            />
            <input
              autoFocus
              aria-label={`Rename collection ${col.name}`}
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") setRenameTarget(null);
              }}
              className="h-6 min-w-0 flex-1 rounded-md border border-[var(--vz-primary-brand)] bg-[var(--vz-surface)] px-1.5 text-xs font-semibold text-[var(--vz-text-primary)] outline-none"
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (suppressClickRef.current) return;
              toggleExpandedCol(col.id);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              startRename({ kind: "collection", colId: col.id, id: col.id }, col.name);
            }}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-xs font-semibold text-[var(--vz-text-primary)]"
          >
            {isOpen ? (
              <ChevronDown
                className="h-3.5 w-3.5 shrink-0 text-[var(--vz-text-muted)]"
                strokeWidth={1.75}
              />
            ) : (
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0 text-[var(--vz-text-muted)]"
                strokeWidth={1.75}
              />
            )}
            {isOpen ? (
              <FolderOpen
                className="h-4 w-4 shrink-0 text-[var(--vz-primary-brand)]"
                strokeWidth={1.75}
              />
            ) : (
              <FolderIcon
                className="h-4 w-4 shrink-0 text-[var(--vz-primary-brand)]"
                strokeWidth={1.75}
              />
            )}
            <span className="truncate">{col.name}</span>
          </button>
        )}

        {!isRenaming && (
          <div
            data-no-drag
            className="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex"
          >
            <button
              type="button"
              aria-label={`Rename collection ${col.name}`}
              title="Rename collection"
              onClick={(e) => {
                e.stopPropagation();
                startRename({ kind: "collection", colId: col.id, id: col.id }, col.name);
              }}
              className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-primary-soft)] hover:text-[var(--vz-primary)]"
            >
              <Pencil className="h-3 w-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              aria-label={`New folder in ${col.name}`}
              title="New folder"
              onClick={(e) => {
                e.stopPropagation();
                setCreatingFolderTarget({ colId: col.id, parentFolderId: null });
                setNewFolderName("");
              }}
              className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-primary-soft)] hover:text-[var(--vz-primary)]"
            >
              <FolderPlus className="h-3 w-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              aria-label={`Delete collection ${col.name}`}
              title="Delete collection"
              onClick={(e) => {
                e.stopPropagation();
                confirmDeleteCollection(col.id, col.name);
              }}
              className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
            >
              <Trash2 className="h-3 w-3" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              aria-label={`More actions for ${col.name}`}
              title="More collection actions"
              onClick={(e) =>
                openContextMenu(e, {
                  kind: "collection",
                  colId: col.id,
                  itemId: col.id,
                  itemName: col.name,
                })
              }
              className="inline-flex rounded-lg p-1 text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
            >
              <MoreHorizontal className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside
      aria-label="Collections Explorer"
      style={{ width: `${sidebarWidth}px` }}
      className="vz-card-subtle flex min-h-0 shrink-0 flex-col justify-between gap-4 overflow-hidden rounded-[20px] p-4"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        {/* Header + Actions */}
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">Collections</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="New collection"
              title="New Collection"
              onClick={() => setCreatingCol((v) => !v)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)] transition-colors hover:bg-[var(--vz-primary)] hover:text-[var(--vz-on-primary)]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              aria-label="Collapse all folders"
              title="Collapse All"
              onClick={collapseAllTree}
              className="inline-flex h-7 w-7 items-center justify-center rounded-xl text-[var(--vz-text-muted)] transition-colors hover:bg-[var(--vz-surface)] hover:text-[var(--vz-text-primary)]"
            >
              <ChevronsDownUp className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {creatingCol && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newColName.trim()) {
                createCollection(newColName);
                setNewColName("");
                setCreatingCol(false);
              }
            }}
            className="flex items-center gap-1.5"
          >
            <input
              autoFocus
              value={newColName}
              onChange={(e) => setNewColName(e.target.value)}
              placeholder="Collection name..."
              className="h-8 min-w-0 flex-1 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3 text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
            />
            <button
              type="submit"
              className="vz-btn-primary h-8 rounded-full px-3 text-xs font-semibold"
            >
              Add
            </button>
          </form>
        )}

        {/* Filter Tree Input */}
        <div className="flex h-9 items-center gap-2 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3">
          <Filter className="h-3.5 w-3.5 shrink-0 text-[var(--vz-text-muted)]" strokeWidth={1.75} />
          <input
            type="search"
            aria-label="Filter collection tree"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter tree..."
            className="w-full bg-transparent text-xs font-medium text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none"
          />
        </div>

        {/* Collection Tree */}
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
          {collections.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] p-5 text-center">
              <p className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                No collections yet
              </p>
              <button
                type="button"
                onClick={() => setCreatingCol(true)}
                className="vz-btn-primary inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                New Collection
              </button>
            </div>
          ) : (
            collections.map((col) => {
              const isOpen = expandedCols.includes(col.id) || Boolean(q);
              const rootReqs = col.requests.filter(reqMatches);
              return (
                <div key={col.id} className="flex flex-col gap-1">
                  {renderCollectionHeader(col, isOpen)}
                  {renderNewFolderForm(col.id, null)}

                  {isOpen && (
                    <div className="flex flex-col gap-1">
                      {col.folders.map((f, i) =>
                        renderFolder(f, col.id, i, col.folders.length, false),
                      )}
                      {rootReqs.length > 0 && (
                        <div className="flex flex-col gap-0.5 pl-4">
                          {rootReqs.map((r, i) =>
                            renderRequestRow(r, col.id, null, i, col.requests.length),
                          )}
                        </div>
                      )}
                      {activeDrag &&
                        activeDrag.payload.colId === col.id &&
                        activeDrag.payload.inFolder && (
                          <div
                            data-tree-kind="collection-root"
                            data-tree-col={col.id}
                            data-tree-id={col.id}
                            className={`ml-3 mt-1 flex items-center justify-center gap-1.5 rounded-xl border border-dashed px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                              dropIndicator?.targetKind === "collection-root" &&
                              dropIndicator.targetId === col.id
                                ? "border-[var(--vz-primary-brand)] bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                                : "border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] text-[var(--vz-text-muted)]"
                            }`}
                          >
                            <FolderUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                            <span>Drop to move out of folder</span>
                          </div>
                        )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Pingo Local Engine Card */}
      <div className="flex items-center gap-3 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-3">
        <PingoMascot
          variant="happy"
          size={40}
          className="shrink-0 rounded-xl border border-[var(--vz-border-card)]"
          label="Pingo local workspace mascot"
        />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-xs font-semibold text-[var(--vz-text-primary)]">
            Unified Engine
          </span>
          <span className="truncate text-[11px] font-medium text-[var(--vz-text-muted)]">
            REST · GQL · WS · SSE
          </span>
        </div>
      </div>

      {/* Floating Drag Ghost Pill */}
      {activeDrag && (
        <div
          style={{ left: `${activeDrag.x + 12}px`, top: `${activeDrag.y + 10}px` }}
          className="vz-popover pointer-events-none fixed z-50 flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold text-[var(--vz-text-primary)]"
        >
          {activeDrag.payload.kind === "request" ? (
            <span
              className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
              style={methodBadgeStyle(activeDrag.payload.badge)}
            >
              {activeDrag.payload.badge}
            </span>
          ) : (
            <FolderIcon className="h-3.5 w-3.5 text-[var(--vz-primary-brand)]" strokeWidth={1.75} />
          )}
          <span className="max-w-[180px] truncate">{activeDrag.payload.label}</span>
        </div>
      )}

      {/* Floating Context / Overflow Action Menu */}
      {menu && (
        <div
          role="menu"
          aria-label="Tree item actions"
          style={{ left: `${menu.x}px`, top: `${menu.y}px` }}
          onClick={(e) => e.stopPropagation()}
          className="vz-popover fixed z-50 flex w-48 flex-col gap-0.5 rounded-2xl p-1.5 text-xs font-semibold"
        >
          {menu.kind === "collection" && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  startRename({ kind: "collection", colId: menu.colId, id: menu.itemId }, menu.itemName)
                }
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <Pencil className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                Rename Collection
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreatingFolderTarget({ colId: menu.colId, parentFolderId: null });
                  setNewFolderName("");
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <FolderPlus className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                New Folder
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  createRequestInCollection(menu.colId, null, "http");
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                New Request
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  duplicateCollection(menu.colId);
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                Duplicate Collection
              </button>
              <div className="my-1 border-t border-[var(--vz-border-card)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetColId = menu.colId;
                  const targetName = menu.itemName;
                  setMenu(null);
                  confirmDeleteCollection(targetColId, targetName);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-danger-fg)] hover:bg-[var(--vz-danger-bg)]"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Delete Collection
              </button>
            </>
          )}

          {menu.kind === "folder" && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  startRename({ kind: "folder", colId: menu.colId, id: menu.itemId }, menu.itemName)
                }
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <Pencil className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                Rename Folder
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  createRequestInCollection(menu.colId, menu.itemId, "http");
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                New Request
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCreatingFolderTarget({ colId: menu.colId, parentFolderId: menu.itemId });
                  setNewFolderName("");
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <FolderPlus className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                New Subfolder
              </button>
              <div className="my-1 border-t border-[var(--vz-border-card)]" />
              <button
                type="button"
                role="menuitem"
                disabled={!menu.canMoveUp}
                onClick={() => {
                  moveFolderStep(menu.colId, menu.itemId, "up");
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)] disabled:opacity-40"
              >
                <ArrowUp className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                Move Up
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!menu.canMoveDown}
                onClick={() => {
                  moveFolderStep(menu.colId, menu.itemId, "down");
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)] disabled:opacity-40"
              >
                <ArrowDown
                  className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]"
                  strokeWidth={1.75}
                />
                Move Down
              </button>
              {menu.inFolder && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    reorderFolder(menu.colId, menu.itemId, null, "inside");
                    setMenu(null);
                  }}
                  className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
                >
                  <FolderUp className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                  Move Out of Folder
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  duplicateFolder(menu.colId, menu.itemId);
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                Duplicate Folder
              </button>
              <div className="my-1 border-t border-[var(--vz-border-card)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetColId = menu.colId;
                  const targetId = menu.itemId;
                  const targetName = menu.itemName;
                  setMenu(null);
                  confirmDeleteFolder(targetColId, targetId, targetName);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-danger-fg)] hover:bg-[var(--vz-danger-bg)]"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Delete Folder
              </button>
            </>
          )}

          {menu.kind === "request" && (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() =>
                  startRename({ kind: "request", colId: menu.colId, id: menu.itemId }, menu.itemName)
                }
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <Pencil className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                Rename Request
              </button>
              <div className="my-1 border-t border-[var(--vz-border-card)]" />
              <button
                type="button"
                role="menuitem"
                disabled={!menu.canMoveUp}
                onClick={() => {
                  moveRequestStep(menu.colId, menu.itemId, "up");
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)] disabled:opacity-40"
              >
                <ArrowUp className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                Move Up
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={!menu.canMoveDown}
                onClick={() => {
                  moveRequestStep(menu.colId, menu.itemId, "down");
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)] disabled:opacity-40"
              >
                <ArrowDown
                  className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]"
                  strokeWidth={1.75}
                />
                Move Down
              </button>
              {menu.inFolder && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    moveRequestToFolder(menu.colId, menu.itemId, null);
                    setMenu(null);
                  }}
                  className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
                >
                  <FolderUp className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                  Move Out of Folder
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  duplicateRequest(menu.colId, menu.itemId);
                  setMenu(null);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <Copy className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                Duplicate Request
              </button>
              <div className="my-1 border-t border-[var(--vz-border-card)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const targetColId = menu.colId;
                  const targetId = menu.itemId;
                  const targetName = menu.itemName;
                  setMenu(null);
                  confirmDeleteRequest(targetColId, targetId, targetName);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-danger-fg)] hover:bg-[var(--vz-danger-bg)]"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                Delete Request
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
