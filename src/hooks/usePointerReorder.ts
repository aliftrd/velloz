import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

interface UsePointerReorderOptions {
  dataAttr: string;
  onReorder: (fromIndex: number, toIndex: number) => void;
}

export interface DragReorderState {
  from: number;
  over: number;
  position: "before" | "after";
}

function findRowByPoint(
  dataAttr: string,
  container: HTMLElement | null,
  clientY: number,
): number | null {
  const root: ParentNode = container ?? document;
  const rows = Array.from(root.querySelectorAll<HTMLElement>(`[${dataAttr}]`));
  if (rows.length === 0) return null;

  for (const row of rows) {
    const rect = row.getBoundingClientRect();
    if (clientY >= rect.top && clientY <= rect.bottom) {
      const idx = Number(row.getAttribute(dataAttr));
      return Number.isNaN(idx) ? null : idx;
    }
  }

  const firstRect = rows[0].getBoundingClientRect();
  if (clientY < firstRect.top) {
    const idx = Number(rows[0].getAttribute(dataAttr));
    return Number.isNaN(idx) ? null : idx;
  }
  const lastRect = rows[rows.length - 1].getBoundingClientRect();
  if (clientY > lastRect.bottom) {
    const idx = Number(rows[rows.length - 1].getAttribute(dataAttr));
    return Number.isNaN(idx) ? null : idx;
  }

  return null;
}

/**
 * Pure PointerEvent + MouseEvent drag-to-reorder hook.
 * Works reliably inside <table> rows, nested <input> elements,
 * and macOS Tauri WKWebView trackpad gestures (including tap/three-finger drag).
 */
export function usePointerReorder({ dataAttr, onReorder }: UsePointerReorderOptions) {
  const [dragState, setDragState] = useState<DragReorderState | null>(null);
  const fromRef = useRef<number | null>(null);
  const overRef = useRef<number | null>(null);
  const containerRef = useRef<HTMLElement | null>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  useEffect(() => {
    const cancel = () => {
      if (fromRef.current === null) return;
      fromRef.current = null;
      overRef.current = null;
      containerRef.current = null;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      setDragState(null);
    };

    const handleMoveY = (clientY: number | undefined) => {
      const from = fromRef.current;
      if (from === null || typeof clientY !== "number") return;
      const idx = findRowByPoint(dataAttr, containerRef.current, clientY);
      if (idx === null) return;
      const position: "before" | "after" = idx < from ? "before" : "after";
      if (idx !== overRef.current) {
        overRef.current = idx;
        setDragState({ from, over: idx, position });
      }
    };

    const onPointerMove = (e: PointerEvent) => handleMoveY(e.clientY);
    const onMouseMove = (e: MouseEvent) => handleMoveY(e.clientY);

    const finish = () => {
      const from = fromRef.current;
      const over = overRef.current;
      if (from === null) return;
      cancel();
      if (over !== null && from !== over) {
        onReorderRef.current(from, over);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && fromRef.current !== null) {
        cancel();
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("pointerup", finish);
    window.addEventListener("mouseup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("mouseup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dataAttr]);

  const startDrag = (
    index: number,
    e: ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement>,
  ) => {
    if (e.button !== 0 || fromRef.current !== null) return;
    e.preventDefault();
    e.stopPropagation();

    const rowEl = e.currentTarget.closest(`[${dataAttr}]`);
    containerRef.current = rowEl?.parentElement ?? null;

    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";
    window.getSelection()?.removeAllRanges();

    fromRef.current = index;
    overRef.current = index;
    setDragState({ from: index, over: index, position: "after" });
  };

  return { dragState, startDrag };
}

export function reorderArray<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return list;
  }
  const next = [...list];
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}
