import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Copy,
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
import { createPortal } from "react-dom";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  exportCollectionOpenApi,
  exportCollectionPostman,
  isTauriRuntime,
  writeTextFile,
} from "../../lib/tauri";
import { methodBadgeStyle } from "../../lib/theme";
import { STANDALONE_COLLECTION_ID, isStandaloneCollection } from "../../store/defaults";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { Collection, Folder, RequestItem } from "../../types/velloz";
import { CreateItemModal, type CreateItemKind } from "../modals/CreateItemModal";
import { PingoMascot } from "../shared/PingoMascot";
import { TreeContextMenu } from "./TreeContextMenu";
import type { ContextMenuState, DragPayload, DropIndicator, RenameTarget } from "./treeTypes";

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
    renameCollection,
    reorderCollection,
    duplicateCollection,
    deleteCollection,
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
    moveRequestBetweenCollections,
    moveFolderBetweenCollections,
    moveRequestToStandalone,
    moveFolderToStandalone,
    moveRequestStep,
    requestConfirm,
    showToast,
    teamPresence,
    teamStatus,
  } = useWorkbenchStore();

  const standaloneCol = collections.find((c) => isStandaloneCollection(c)) ?? null;
  const regularCollections = collections.filter((c) => !isStandaloneCollection(c));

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
  const [createModal, setCreateModal] = useState<{
    open: boolean;
    kind: CreateItemKind;
    colId?: string;
    folderId?: string;
  }>({ open: false, kind: "collection" });
  const [renameTarget, setRenameTarget] = useState<RenameTarget | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const openCreateModal = (kind: CreateItemKind, colId?: string, folderId?: string) => {
    setCreateModal({ open: true, kind, colId, folderId });
  };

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
  const treeContainerRef = useRef<HTMLDivElement>(null);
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
      let rowEl = els
        .map((el) => el.closest("[data-tree-kind]") as HTMLElement | null)
        .find((el): el is HTMLElement => el !== null) ?? null;

      // Fallback: match by vertical band inside tree container, or empty sidebar space -> standalone root
      if (!rowEl && treeContainerRef.current) {
        const containerRect = treeContainerRef.current.getBoundingClientRect();
        if (
          clientX >= containerRect.left &&
          clientX <= containerRect.right &&
          clientY >= containerRect.top &&
          clientY <= containerRect.bottom
        ) {
          const candidates = treeContainerRef.current.querySelectorAll<HTMLElement>("[data-tree-kind]");
          for (const candidate of candidates) {
            const r = candidate.getBoundingClientRect();
            if (clientY >= r.top && clientY <= r.bottom) {
              rowEl = candidate;
              break;
            }
          }
          // Dropped in empty space inside the sidebar tree -> move out of collection / folder to standalone root
          if (
            !rowEl &&
            (payload.kind === "request" || payload.kind === "folder") &&
            (payload.colId !== STANDALONE_COLLECTION_ID || payload.inFolder)
          ) {
            return {
              targetKind: "standalone-root",
              targetColId: STANDALONE_COLLECTION_ID,
              targetId: STANDALONE_COLLECTION_ID,
              position: "inside",
            };
          }
        }
      }
      if (!rowEl) return null;

      const targetKind = rowEl.dataset.treeKind as
        | "collection"
        | "collection-root"
        | "folder"
        | "request"
        | "standalone-root"
        | undefined;
      const targetColId = rowEl.dataset.treeCol;
      const targetId = rowEl.dataset.treeId;
      if (!targetKind || !targetColId || !targetId) return null;

      // Ignore dropping onto itself
      if (payload.kind === targetKind && payload.id === targetId) return null;

      // Standalone root drop zone (moves folder/request completely out of any collection)
      if (targetKind === "standalone-root") {
        if (
          (payload.kind === "folder" || payload.kind === "request") &&
          (payload.colId !== STANDALONE_COLLECTION_ID || payload.inFolder)
        ) {
          return {
            targetKind: "standalone-root",
            targetColId: STANDALONE_COLLECTION_ID,
            targetId: STANDALONE_COLLECTION_ID,
            position: "inside",
          };
        }
        return null;
      }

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

      const sameCol = payload.colId === targetColId;

      // Don't highlight a collection header as a drop target when item is already at that collection's root
      if (sameCol && !payload.inFolder && targetKind === "collection") {
        return null;
      }

      // Folder or Request dragging works both inside the same collection AND across collections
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

    const cancelDrag = () => {
      pendingDragRef.current = null;
      dropIndicatorRef.current = null;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      setActiveDrag(null);
      setDropIndicator(null);
    };

    const handleMove = (clientX: number, clientY: number) => {
      const pending = pendingDragRef.current;
      if (!pending) return;

      if (!pending.started) {
        const dx = clientX - pending.startX;
        const dy = clientY - pending.startY;
        if (Math.hypot(dx, dy) < 5) return;
        pending.started = true;
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
        window.getSelection()?.removeAllRanges();
        setMenu(null);
      }

      setActiveDrag({ payload: pending.payload, x: clientX, y: clientY });
      const nextDrop = computeDropTarget(pending.payload, clientX, clientY);
      dropIndicatorRef.current = nextDrop;
      setDropIndicator(nextDrop);
    };

    const onPointerMove = (e: PointerEvent) => handleMove(e.clientX, e.clientY);
    const onMouseMove = (e: MouseEvent) => handleMove(e.clientX, e.clientY);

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
            const sameCol = payload.colId === indicator.targetColId;
            if (indicator.targetKind === "standalone-root") {
              moveFolderToStandalone(payload.colId, payload.id);
              if (payload.colId !== STANDALONE_COLLECTION_ID) {
                showToast(`Moved "${payload.label}" out of collection`, "success");
              }
            } else if (indicator.targetKind === "collection" || indicator.targetKind === "collection-root") {
              if (sameCol) reorderFolder(payload.colId, payload.id, null, "inside");
              else moveFolderBetweenCollections(payload.colId, payload.id, indicator.targetColId, null, "inside");
            } else if (indicator.targetKind === "folder") {
              if (sameCol) {
                reorderFolder(payload.colId, payload.id, indicator.targetId, indicator.position);
              } else {
                moveFolderBetweenCollections(
                  payload.colId,
                  payload.id,
                  indicator.targetColId,
                  indicator.targetId,
                  indicator.position,
                );
              }
            }
          } else if (payload.kind === "request") {
            const sameCol = payload.colId === indicator.targetColId;
            if (indicator.targetKind === "standalone-root") {
              moveRequestToStandalone(payload.colId, payload.id);
              if (payload.colId !== STANDALONE_COLLECTION_ID) {
                showToast(`Moved "${payload.label}" out of collection`, "success");
              }
            } else if (indicator.targetKind === "request") {
              const pos = indicator.position === "before" ? "before" : "after";
              if (sameCol) {
                reorderRequest(payload.colId, payload.id, indicator.targetId, pos);
              } else {
                moveRequestBetweenCollections(
                  payload.colId,
                  payload.id,
                  indicator.targetColId,
                  null,
                  indicator.targetId,
                  pos,
                );
              }
            } else if (indicator.targetKind === "folder") {
              if (sameCol) {
                moveRequestToFolder(payload.colId, payload.id, indicator.targetId);
              } else {
                moveRequestBetweenCollections(
                  payload.colId,
                  payload.id,
                  indicator.targetColId,
                  indicator.targetId,
                );
              }
            } else if (
              indicator.targetKind === "collection" ||
              indicator.targetKind === "collection-root"
            ) {
              if (sameCol) {
                moveRequestToFolder(payload.colId, payload.id, null);
              } else {
                moveRequestBetweenCollections(payload.colId, payload.id, indicator.targetColId, null);
              }
            }
          }
        }
      }

      cancelDrag();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pendingDragRef.current) {
        cancelDrag();
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("mouseup", onPointerUp);
    window.addEventListener("pointercancel", cancelDrag);
    window.addEventListener("blur", cancelDrag);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("mouseup", onPointerUp);
      window.removeEventListener("pointercancel", cancelDrag);
      window.removeEventListener("blur", cancelDrag);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [
    reorderCollection,
    reorderFolder,
    reorderRequest,
    moveRequestToFolder,
    moveRequestBetweenCollections,
    moveFolderBetweenCollections,
    moveRequestToStandalone,
    moveFolderToStandalone,
    showToast,
  ]);

  const beginPointerDrag = (
    e: ReactPointerEvent | ReactMouseEvent,
    payload: DragPayload,
  ) => {
    if (e.button !== 0 || renameTarget) return;
    if ((e.target as HTMLElement).closest("input, [data-no-drag]")) return;
    e.preventDefault();
    if (pendingDragRef.current) return;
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
        onMouseDown={(e) =>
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
            inCollection: colId !== STANDALONE_COLLECTION_ID,
            canMoveUp: index > 0,
            canMoveDown: index < siblingsCount - 1,
          })
        }
        className={`group relative flex touch-none select-none items-center justify-between gap-1 rounded-xl px-1.5 py-1.5 transition-colors duration-150 ${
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
            {teamPresence
              .filter((p) => p.requestId === req.id && p.memberId !== teamStatus?.memberId)
              .slice(0, 3)
              .map((p) => (
                <span
                  key={p.memberId}
                  title={`${p.name}${p.field ? ` (${p.field})` : ""}`}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--vz-primary-brand)] text-[9px] font-bold text-white"
                >
                  {(p.name.trim()[0] ?? "?").toUpperCase()}
                </span>
              ))}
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
                  inCollection: colId !== STANDALONE_COLLECTION_ID,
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
      <div key={folder.id} className="flex flex-col gap-0.5">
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
          onMouseDown={(e) =>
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
              inCollection: colId !== STANDALONE_COLLECTION_ID,
              canMoveUp: index > 0,
              canMoveDown: index < siblingsCount - 1,
            })
          }
          className={`group relative flex touch-none select-none items-center justify-between gap-1 rounded-xl px-1.5 py-1 transition-colors duration-150 ${
            isDropInside
              ? "bg-[var(--vz-primary-soft)] shadow-[inset_0_0_0_1.5px_var(--vz-primary-brand)]"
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
                    inCollection: colId !== STANDALONE_COLLECTION_ID,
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

        {isOpen && (
          <div className="ml-3.5 flex flex-col gap-0.5 border-l border-[var(--vz-border-card)] pl-2.5">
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
        onMouseDown={(e) =>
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
        className={`group relative flex touch-none select-none items-center justify-between gap-1 rounded-xl px-1.5 py-1 transition-colors ${
          isDropInside
            ? "bg-[var(--vz-primary-soft)] shadow-[inset_0_0_0_1.5px_var(--vz-primary-brand)]"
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
                openCreateModal("folder", col.id, "");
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
      className="vz-card-subtle flex min-h-0 shrink-0 flex-col justify-between gap-2.5 overflow-hidden rounded-[20px] p-2.5"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        {/* Header + Actions */}
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">Collections</h2>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Create new item"
              title="New Collection, Folder, or Request"
              onClick={() => {
                openCreateModal(regularCollections.length === 0 ? "collection" : "request");
              }}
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

        {/* Pinned Out-of-Collection Drop Bar (always visible while dragging from a collection) */}
        {activeDrag &&
          (activeDrag.payload.kind === "request" || activeDrag.payload.kind === "folder") &&
          activeDrag.payload.colId !== STANDALONE_COLLECTION_ID && (
            <div
              data-tree-kind="standalone-root"
              data-tree-col={STANDALONE_COLLECTION_ID}
              data-tree-id={STANDALONE_COLLECTION_ID}
              className={`flex shrink-0 select-none items-center justify-center gap-1.5 rounded-xl border border-dashed px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                dropIndicator?.targetKind === "standalone-root"
                  ? "border-[var(--vz-primary-brand)] bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                  : "border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] text-[var(--vz-text-muted)]"
              }`}
            >
              <FolderUp className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Drop here to move out of collection</span>
            </div>
          )}

        {/* Collection Tree */}
        <div
          ref={treeContainerRef}
          className="flex min-h-0 flex-1 select-none flex-col gap-2 overflow-y-auto overflow-x-hidden px-0.5 pr-2"
        >
          {regularCollections.length === 0 &&
          (!standaloneCol ||
            (standaloneCol.folders.length === 0 && standaloneCol.requests.length === 0)) ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] p-5 text-center">
              <p className="text-xs font-semibold text-[var(--vz-text-secondary)]">
                No collections yet
              </p>
              <button
                type="button"
                onClick={() => openCreateModal("collection")}
                className="vz-btn-primary inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-3.5 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                New Collection
              </button>
            </div>
          ) : (
            <>
              {/* Standalone Requests & Folders (outside any collection) */}
              {standaloneCol &&
                (standaloneCol.folders.length > 0 || standaloneCol.requests.length > 0) && (
                  <div className="flex flex-col gap-0.5">
                    {standaloneCol.folders.map((f, i) =>
                      renderFolder(f, STANDALONE_COLLECTION_ID, i, standaloneCol.folders.length, false),
                    )}
                    {standaloneCol.requests.filter(reqMatches).map((r, i) =>
                      renderRequestRow(
                        r,
                        STANDALONE_COLLECTION_ID,
                        null,
                        i,
                        standaloneCol.requests.length,
                      ),
                    )}
                    {activeDrag &&
                      activeDrag.payload.colId === STANDALONE_COLLECTION_ID &&
                      activeDrag.payload.inFolder && (
                        <div
                          data-tree-kind="standalone-root"
                          data-tree-col={STANDALONE_COLLECTION_ID}
                          data-tree-id={STANDALONE_COLLECTION_ID}
                          className={`mt-1 flex select-none items-center justify-center gap-1.5 rounded-xl border border-dashed px-2.5 py-2 text-[11px] font-semibold transition-colors ${
                            dropIndicator?.targetKind === "standalone-root"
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

              {regularCollections.map((col) => {
                const isOpen = expandedCols.includes(col.id) || Boolean(q);
                const rootReqs = col.requests.filter(reqMatches);
                return (
                  <div key={col.id} className="flex flex-col gap-1">
                    {renderCollectionHeader(col, isOpen)}

                    {isOpen && (
                      <div className="ml-3 flex flex-col gap-0.5 border-l border-[var(--vz-border-card)] pl-2">
                        {col.folders.map((f, i) =>
                          renderFolder(f, col.id, i, col.folders.length, false),
                        )}
                        {rootReqs.map((r, i) =>
                          renderRequestRow(r, col.id, null, i, col.requests.length),
                        )}
                        {activeDrag &&
                          activeDrag.payload.colId === col.id &&
                          activeDrag.payload.inFolder && (
                            <div
                              data-tree-kind="collection-root"
                              data-tree-col={col.id}
                              data-tree-id={col.id}
                              className={`mt-1 flex select-none items-center justify-center gap-1.5 rounded-xl border border-dashed px-2.5 py-2 text-[11px] font-semibold transition-colors ${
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
              })}
            </>
          )}
          {activeDrag &&
            (activeDrag.payload.kind === "request" || activeDrag.payload.kind === "folder") &&
            activeDrag.payload.colId !== STANDALONE_COLLECTION_ID && (
              <div
                data-tree-kind="standalone-root"
                data-tree-col={STANDALONE_COLLECTION_ID}
                data-tree-id={STANDALONE_COLLECTION_ID}
                className={`mt-1 flex select-none items-center justify-center gap-1.5 rounded-xl border border-dashed px-2.5 py-3 text-[11px] font-semibold transition-colors ${
                  dropIndicator?.targetKind === "standalone-root"
                    ? "border-[var(--vz-primary-brand)] bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                    : "border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] text-[var(--vz-text-muted)]"
                }`}
              >
                <FolderUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Drop here to move out of collection</span>
              </div>
            )}
        </div>
      </div>

      {/* Pingo Local Engine Card */}
      <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-2">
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

      {/* Floating Drag Ghost Pill (portaled to body so scroll containers never clip it) */}
      {activeDrag &&
        typeof document !== "undefined" &&
        createPortal(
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
              <FolderIcon
                className="h-3.5 w-3.5 text-[var(--vz-primary-brand)]"
                strokeWidth={1.75}
              />
            )}
            <span className="max-w-[180px] truncate">{activeDrag.payload.label}</span>
          </div>,
          document.body,
        )}

      {/* Floating Context / Overflow Action Menu */}
      {menu && (
        <TreeContextMenu
          menu={menu}
          otherCollections={regularCollections
            .filter((c) => c.id !== menu.colId)
            .map((c) => ({ id: c.id, name: c.name }))}
          onClose={() => setMenu(null)}
          onStartRename={startRename}
          onOpenCreate={openCreateModal}
          onCreateRequest={(colId, folderId) => createRequestInCollection(colId, folderId, "http")}
          onDuplicateCollection={duplicateCollection}
          onExportCollection={(colId, format) => {
            void (async () => {
              const col = collections.find((c) => c.id === colId);
              if (!col) return;
              try {
                const safeName = col.name.trim().replace(/[^\w.-]+/g, "_") || "collection";
                const suffix = format === "postman" ? "postman_collection.json" : "openapi.json";
                let content = "";
                let skipped: string[] = [];
                if (format === "postman") {
                  content = await exportCollectionPostman(col);
                } else {
                  const res = await exportCollectionOpenApi(col);
                  content = res.json;
                  skipped = res.skipped;
                }
                if (isTauriRuntime()) {
                  const targetPath = await saveDialog({
                    defaultPath: `${safeName}.${suffix}`,
                    filters: [{ name: "JSON", extensions: ["json"] }],
                  });
                  if (!targetPath) return;
                  await writeTextFile(targetPath, content);
                } else {
                  const blob = new Blob([content], { type: "application/json" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `${safeName}.${suffix}`;
                  a.click();
                  URL.revokeObjectURL(url);
                }
                if (skipped.length > 0) {
                  requestConfirm({
                    title: `Exported with ${skipped.length} skipped item(s)`,
                    message: `OpenAPI 3.0 cannot represent:\n- ${skipped.join("\n- ")}`,
                    confirmLabel: "OK",
                    onConfirm: () => {},
                  });
                } else {
                  showToast(`Exported "${col.name}" (${format})`, "success");
                }
              } catch (err) {
                showToast(
                  `Export failed: ${err instanceof Error ? err.message : String(err)}`,
                  "error",
                );
              }
            })();
          }}
          onDeleteCollection={confirmDeleteCollection}
          onMoveFolderStep={moveFolderStep}
          onMoveFolderOut={(colId, folderId) => reorderFolder(colId, folderId, null, "inside")}
          onMoveFolderOutOfCollection={(colId, folderId, name) => {
            moveFolderToStandalone(colId, folderId);
            showToast(`Moved "${name}" out of collection`, "success");
          }}
          onMoveFolderToCollection={(colId, folderId, targetColId) =>
            moveFolderBetweenCollections(colId, folderId, targetColId, null, "inside")
          }
          onDuplicateFolder={duplicateFolder}
          onDeleteFolder={confirmDeleteFolder}
          onMoveRequestStep={moveRequestStep}
          onMoveRequestOut={(colId, reqId) => moveRequestToFolder(colId, reqId, null)}
          onMoveRequestOutOfCollection={(colId, reqId, name) => {
            moveRequestToStandalone(colId, reqId);
            showToast(`Moved "${name}" out of collection`, "success");
          }}
          onMoveRequestToCollection={(colId, reqId, targetColId) =>
            moveRequestBetweenCollections(colId, reqId, targetColId, null)
          }
          onDuplicateRequest={duplicateRequest}
          onDeleteRequest={confirmDeleteRequest}
        />
      )}

      <CreateItemModal
        open={createModal.open}
        initialKind={createModal.kind}
        initialCollectionId={createModal.colId}
        initialFolderId={createModal.folderId}
        onClose={() => setCreateModal((prev) => ({ ...prev, open: false }))}
      />
    </aside>
  );
}
