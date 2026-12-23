export type DragPayload =
  | { kind: "collection"; colId: string; id: string; label: string; inFolder?: false }
  | { kind: "folder"; colId: string; id: string; label: string; inFolder: boolean }
  | { kind: "request"; colId: string; id: string; label: string; badge: string; inFolder: boolean };

export type DropIndicator = {
  targetKind: "collection" | "collection-root" | "folder" | "request" | "standalone-root";
  targetColId: string;
  targetId: string;
  position: "before" | "after" | "inside";
};

export type RenameTarget = {
  kind: "collection" | "folder" | "request";
  colId: string;
  id: string;
};

export type ContextMenuState = {
  kind: "collection" | "folder" | "request";
  colId: string;
  itemId: string;
  itemName: string;
  inFolder?: boolean;
  inCollection?: boolean;
  x: number;
  y: number;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
};
