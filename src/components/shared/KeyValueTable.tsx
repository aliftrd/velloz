import { useEffect, useRef, useState } from "react";
import { FileCode, GripVertical, Plus, Trash2 } from "lucide-react";
import { filterHeaderTemplates } from "../../lib/httpHeaders";
import type { KeyValue } from "../../types/velloz";
import { VarInput } from "./VarInput";

interface KeyValueTableProps {
  rows: KeyValue[];
  onChange: (rows: KeyValue[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  enableHeaderTemplates?: boolean;
}

export function KeyValueTable({
  rows,
  onChange,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  enableHeaderTemplates = false,
}: KeyValueTableProps) {
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null);
  const [dragState, setDragState] = useState<{ from: number; over: number } | null>(null);
  const dragFromRef = useRef<number | null>(null);
  const dragOverRef = useRef<number | null>(null);
  const rowsRef = useRef(rows);
  const onChangeRef = useRef(onChange);
  rowsRef.current = rows;
  onChangeRef.current = onChange;

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (dragFromRef.current === null) return;
      const els = document.elementsFromPoint(e.clientX, e.clientY);
      const rowEl = els.find((el) => el.hasAttribute("data-kv-index")) as HTMLElement | undefined;
      if (rowEl) {
        const idx = Number(rowEl.dataset.kvIndex);
        if (!Number.isNaN(idx) && idx !== dragOverRef.current) {
          dragOverRef.current = idx;
          setDragState({ from: dragFromRef.current, over: idx });
        }
      }
    };
    const onUp = () => {
      const from = dragFromRef.current;
      const over = dragOverRef.current;
      if (from !== null && over !== null && from !== over) {
        const next = [...rowsRef.current];
        const [item] = next.splice(from, 1);
        next.splice(over, 0, item);
        onChangeRef.current(next);
      }
      dragFromRef.current = null;
      dragOverRef.current = null;
      setDragState(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  const addRow = () => {
    onChange([
      ...rows,
      {
        id: `kv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        key: "",
        value: "",
        enabled: true,
      },
    ]);
  };

  const updateRow = (id: string, patch: Partial<KeyValue>) => {
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const removeRow = (id: string) => {
    onChange(rows.filter((r) => r.id !== id));
  };

  const toggleBulk = () => {
    if (!bulkMode) {
      const text = rows.map((r) => `${r.enabled ? "" : "//"}${r.key}:${r.value}`).join("\n");
      setBulkText(text);
      setBulkMode(true);
    } else {
      const parsed: KeyValue[] = bulkText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line, idx) => {
          const disabled = line.startsWith("//");
          const clean = disabled ? line.slice(2) : line;
          const sep = clean.indexOf(":");
          const key = sep >= 0 ? clean.slice(0, sep).trim() : clean;
          const value = sep >= 0 ? clean.slice(sep + 1).trim() : "";
          return {
            id: `kv-bulk-${Date.now()}-${idx}`,
            key,
            value,
            enabled: !disabled,
          };
        });
      onChange(parsed);
      setBulkMode(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={addRow}
          className="vz-btn-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} /> Add Row
        </button>
        <button
          type="button"
          onClick={toggleBulk}
          className="vz-btn-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
        >
          <FileCode className="h-3.5 w-3.5" strokeWidth={1.75} />
          {bulkMode ? "Table View" : "Bulk Edit"}
        </button>
      </div>

      {bulkMode ? (
        <textarea
          value={bulkText}
          onChange={(e) => setBulkText(e.target.value)}
          placeholder="Content-Type: application/json&#10;//Disabled-Header: value"
          className="min-h-32 w-full rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--vz-primary-brand)] focus:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]"
        />
      ) : (
        <div className="overflow-visible rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)]">
          <div className="grid grid-cols-[24px_24px_1fr_1fr_32px] items-center gap-2 border-b border-[var(--vz-border-card)] px-3 py-2 text-[11px] font-semibold text-[var(--vz-text-muted)]">
            <span />
            <span />
            <span>{keyPlaceholder}</span>
            <span>{valuePlaceholder}</span>
            <span />
          </div>
          {rows.length === 0 ? (
            <div className="px-3 py-4 text-center text-xs text-[var(--vz-text-muted)]">
              No {keyPlaceholder.toLowerCase()}s added yet. Click &ldquo;Add Row&rdquo; to begin.
            </div>
          ) : (
            rows.map((row, idx) => {
              const headerMatches =
                enableHeaderTemplates && focusedRowId === row.id
                  ? filterHeaderTemplates(row.key).slice(0, 8)
                  : [];
              const isDragging = dragState?.from === idx;
              const isDropOver =
                dragState !== null && dragState.over === idx && dragState.from !== idx;
              return (
                <div
                  key={row.id}
                  data-kv-index={idx}
                  className={`relative grid grid-cols-[24px_24px_1fr_1fr_32px] items-center gap-2 border-b border-[var(--vz-border-card)] px-3 py-1.5 last:border-b-0 ${
                    isDragging ? "opacity-45" : ""
                  } ${isDropOver ? "bg-[var(--vz-primary-soft)]/60" : ""}`}
                >
                  <button
                    type="button"
                    aria-label="Drag to reorder row"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      dragFromRef.current = idx;
                      dragOverRef.current = idx;
                      setDragState({ from: idx, over: idx });
                    }}
                    className="inline-flex h-6 w-6 cursor-grab items-center justify-center text-[var(--vz-text-muted)] active:cursor-grabbing"
                  >
                    <GripVertical className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                  <input
                    type="checkbox"
                    checked={row.enabled}
                    onChange={(e) => updateRow(row.id, { enabled: e.target.checked })}
                    className="h-4 w-4 rounded accent-[var(--vz-primary)]"
                  />
                  <div className="relative">
                    <input
                      value={row.key}
                      onFocus={() => setFocusedRowId(row.id)}
                      onBlur={() => setTimeout(() => setFocusedRowId(null), 120)}
                      onChange={(e) => updateRow(row.id, { key: e.target.value })}
                      placeholder={keyPlaceholder}
                      className="h-8 w-full rounded-lg border border-transparent bg-[var(--vz-surface)] px-2.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                    />
                    {headerMatches.length > 0 && (
                      <div
                        onMouseDown={(e) => e.preventDefault()}
                        className="vz-popover absolute left-0 top-9 z-40 max-h-52 w-72 overflow-y-auto rounded-2xl p-1.5"
                      >
                        {headerMatches.map((tpl) => (
                          <button
                            key={tpl.key}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              updateRow(row.id, {
                                key: tpl.key,
                                value: row.value || tpl.defaultValue,
                              });
                              setFocusedRowId(null);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left hover:bg-[var(--vz-primary-soft)]"
                          >
                            <span className="font-mono font-semibold text-[var(--vz-text-primary)]">
                              {tpl.key}
                            </span>
                            <span className="rounded-full bg-[var(--vz-primary-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--vz-primary)]">
                              {tpl.category}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex h-8 min-w-0 items-center rounded-lg border border-transparent bg-[var(--vz-surface)] px-2.5 focus-within:border-[var(--vz-primary-brand)]">
                    <VarInput
                      ariaLabel={`${row.key || keyPlaceholder} value`}
                      value={row.value}
                      onChange={(val) => updateRow(row.id, { value: val })}
                      placeholder={valuePlaceholder}
                      className="!text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Delete row"
                    onClick={() => removeRow(row.id)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--vz-text-muted)] transition-colors hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
