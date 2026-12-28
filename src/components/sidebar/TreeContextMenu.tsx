import {
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  FilePlus2,
  FolderPlus,
  FolderUp,
  Pencil,
  Trash2,
} from "lucide-react";
import type { CreateItemKind } from "../modals/CreateItemModal";
import type { ContextMenuState, RenameTarget } from "./treeTypes";

interface TreeContextMenuProps {
  menu: ContextMenuState;
  otherCollections: { id: string; name: string }[];
  onClose: () => void;
  onStartRename: (target: RenameTarget, currentName: string) => void;
  onOpenCreate: (kind: CreateItemKind, colId: string, folderId: string) => void;
  onCreateRequest: (colId: string, folderId: string | null) => void;
  onDuplicateCollection: (colId: string) => void;
  onExportCollection: (colId: string, format: "postman" | "openapi") => void;
  onDeleteCollection: (colId: string, name: string) => void;
  onMoveFolderStep: (colId: string, folderId: string, dir: "up" | "down") => void;
  onMoveFolderOut: (colId: string, folderId: string) => void;
  onMoveFolderOutOfCollection: (colId: string, folderId: string, name: string) => void;
  onMoveFolderToCollection: (colId: string, folderId: string, targetColId: string) => void;
  onDuplicateFolder: (colId: string, folderId: string) => void;
  onDeleteFolder: (colId: string, folderId: string, name: string) => void;
  onMoveRequestStep: (colId: string, reqId: string, dir: "up" | "down") => void;
  onMoveRequestOut: (colId: string, reqId: string) => void;
  onMoveRequestOutOfCollection: (colId: string, reqId: string, name: string) => void;
  onMoveRequestToCollection: (colId: string, reqId: string, targetColId: string) => void;
  onDuplicateRequest: (colId: string, reqId: string) => void;
  onDeleteRequest: (colId: string, reqId: string, name: string) => void;
}

const ITEM_CLS =
  "flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)] disabled:opacity-40";
const DANGER_CLS =
  "flex items-center gap-2 rounded-xl px-3 py-1.5 text-left text-[var(--vz-danger-fg)] hover:bg-[var(--vz-danger-bg)]";

export function TreeContextMenu({
  menu,
  otherCollections,
  onClose,
  onStartRename,
  onOpenCreate,
  onCreateRequest,
  onDuplicateCollection,
  onExportCollection,
  onDeleteCollection,
  onMoveFolderStep,
  onMoveFolderOut,
  onMoveFolderOutOfCollection,
  onMoveFolderToCollection,
  onDuplicateFolder,
  onDeleteFolder,
  onMoveRequestStep,
  onMoveRequestOut,
  onMoveRequestOutOfCollection,
  onMoveRequestToCollection,
  onDuplicateRequest,
  onDeleteRequest,
}: TreeContextMenuProps) {
  return (
    <div
      role="menu"
      aria-label="Tree item actions"
      style={{ left: `${menu.x}px`, top: `${menu.y}px` }}
      onClick={(e) => e.stopPropagation()}
      className="vz-popover fixed z-50 flex max-h-[calc(100vh-16px)] w-52 flex-col gap-0.5 overflow-y-auto rounded-2xl p-1.5 text-xs font-semibold"
    >
      {menu.kind === "collection" && (
        <>
          <button
            type="button"
            role="menuitem"
            onClick={() =>
              onStartRename({ kind: "collection", colId: menu.colId, id: menu.itemId }, menu.itemName)
            }
            className={ITEM_CLS}
          >
            <Pencil className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
            Rename Collection
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetColId = menu.colId;
              onClose();
              onOpenCreate("folder", targetColId, "");
            }}
            className={ITEM_CLS}
          >
            <FolderPlus className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
            New Folder
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCreateRequest(menu.colId, null);
              onClose();
            }}
            className={ITEM_CLS}
          >
            <FilePlus2 className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
            New Request
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onDuplicateCollection(menu.colId);
              onClose();
            }}
            className={ITEM_CLS}
          >
            <Copy className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
            Duplicate Collection
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetColId = menu.colId;
              onClose();
              onExportCollection(targetColId, "postman");
            }}
            className={ITEM_CLS}
          >
            <Download className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
            Export Postman v2.1
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetColId = menu.colId;
              onClose();
              onExportCollection(targetColId, "openapi");
            }}
            className={ITEM_CLS}
          >
            <Download className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
            Export OpenAPI 3.0
          </button>
          <div className="my-1 border-t border-[var(--vz-border-card)]" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetColId = menu.colId;
              const targetName = menu.itemName;
              onClose();
              onDeleteCollection(targetColId, targetName);
            }}
            className={DANGER_CLS}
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
              onStartRename({ kind: "folder", colId: menu.colId, id: menu.itemId }, menu.itemName)
            }
            className={ITEM_CLS}
          >
            <Pencil className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
            Rename Folder
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCreateRequest(menu.colId, menu.itemId);
              onClose();
            }}
            className={ITEM_CLS}
          >
            <FilePlus2 className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
            New Request
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetColId = menu.colId;
              const targetFolderId = menu.itemId;
              onClose();
              onOpenCreate("folder", targetColId, targetFolderId);
            }}
            className={ITEM_CLS}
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
              onMoveFolderStep(menu.colId, menu.itemId, "up");
              onClose();
            }}
            className={ITEM_CLS}
          >
            <ArrowUp className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
            Move Up
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!menu.canMoveDown}
            onClick={() => {
              onMoveFolderStep(menu.colId, menu.itemId, "down");
              onClose();
            }}
            className={ITEM_CLS}
          >
            <ArrowDown className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
            Move Down
          </button>
          {menu.inFolder && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onMoveFolderOut(menu.colId, menu.itemId);
                onClose();
              }}
              className={ITEM_CLS}
            >
              <FolderUp className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
              Move Out of Folder
            </button>
          )}
          {menu.inCollection && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onMoveFolderOutOfCollection(menu.colId, menu.itemId, menu.itemName);
                onClose();
              }}
              className={ITEM_CLS}
            >
              <FolderUp className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
              Move Out of Collection
            </button>
          )}
          {otherCollections.length > 0 && (
            <div className="flex flex-col gap-0.5 py-0.5">
              <div className="px-3 pt-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]">
                Move to Collection
              </div>
              {otherCollections.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onMoveFolderToCollection(menu.colId, menu.itemId, c.id);
                    onClose();
                  }}
                  className={ITEM_CLS}
                >
                  <FolderPlus className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                  <span className="truncate">{c.name}</span>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onDuplicateFolder(menu.colId, menu.itemId);
              onClose();
            }}
            className={ITEM_CLS}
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
              onClose();
              onDeleteFolder(targetColId, targetId, targetName);
            }}
            className={DANGER_CLS}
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
              onStartRename({ kind: "request", colId: menu.colId, id: menu.itemId }, menu.itemName)
            }
            className={ITEM_CLS}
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
              onMoveRequestStep(menu.colId, menu.itemId, "up");
              onClose();
            }}
            className={ITEM_CLS}
          >
            <ArrowUp className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
            Move Up
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!menu.canMoveDown}
            onClick={() => {
              onMoveRequestStep(menu.colId, menu.itemId, "down");
              onClose();
            }}
            className={ITEM_CLS}
          >
            <ArrowDown className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
            Move Down
          </button>
          {menu.inFolder && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onMoveRequestOut(menu.colId, menu.itemId);
                onClose();
              }}
              className={ITEM_CLS}
            >
              <FolderUp className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
              Move Out of Folder
            </button>
          )}
          {menu.inCollection && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onMoveRequestOutOfCollection(menu.colId, menu.itemId, menu.itemName);
                onClose();
              }}
              className={ITEM_CLS}
            >
              <FolderUp className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
              Move Out of Collection
            </button>
          )}
          {otherCollections.length > 0 && (
            <div className="flex flex-col gap-0.5 py-0.5">
              <div className="px-3 pt-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]">
                Move to Collection
              </div>
              {otherCollections.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onMoveRequestToCollection(menu.colId, menu.itemId, c.id);
                    onClose();
                  }}
                  className={ITEM_CLS}
                >
                  <FolderPlus className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                  <span className="truncate">{c.name}</span>
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onDuplicateRequest(menu.colId, menu.itemId);
              onClose();
            }}
            className={ITEM_CLS}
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
              onClose();
              onDeleteRequest(targetColId, targetId, targetName);
            }}
            className={DANGER_CLS}
          >
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            Delete Request
          </button>
        </>
      )}
    </div>
  );
}
