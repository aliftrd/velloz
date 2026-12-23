import { useState } from "react";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { filterHeaderTemplates } from "../../lib/httpHeaders";
import type { KeyValue } from "../../types/velloz";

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
      const text = rows
        .map((r) => `${r.enabled ? "" : "//"}${r.key}:${r.value}`)
        .join("\n");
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
    <div className="flex flex-col text-xs">
      <div className="mb-1 flex items-center justify-end">
        <button
          type="button"
          onClick={toggleBulk}
          className="rounded border border-[var(--vz-divider)] px-2 py-0.5 text-[11px] font-bold hover:border-[var(--vz-ink)]"
        >
          {bulkMode ? "Key-Value Edit" : "Bulk Edit"}
        </button>
      </div>

      {bulkMode ? (
        <textarea
          value={bulkText}
          onChange={(e) => setBulkText(e.target.value)}
          placeholder="Content-Type: application/json&#10;//Disabled-Header: value"
          className="min-h-32 w-full rounded border border-[var(--vz-divider)] bg-transparent p-2 font-mono text-xs outline-none"
        />
      ) : (
        <>
          <div className="grid grid-cols-[24px_24px_1fr_1fr_32px] items-center gap-2 border-b border-[var(--vz-divider)] px-2 py-1.5 font-bold uppercase text-[var(--vz-muted)]">
            <span />
            <span />
            <span>{keyPlaceholder}</span>
            <span>{valuePlaceholder}</span>
            <span />
          </div>
          {rows.map((row) => {
            const headerMatches =
              enableHeaderTemplates && focusedRowId === row.id
                ? filterHeaderTemplates(row.key).slice(0, 8)
                : [];
            return (
              <div
                key={row.id}
                className="relative grid grid-cols-[24px_24px_1fr_1fr_32px] items-center gap-2 border-b border-[var(--vz-divider)] px-2 py-1"
              >
                <GripVertical className="h-3.5 w-3.5 cursor-grab text-[var(--vz-muted)]" />
                <input
                  type="checkbox"
                  checked={row.enabled}
                  onChange={(e) => updateRow(row.id, { enabled: e.target.checked })}
                />
                <div className="relative">
                  <input
                    value={row.key}
                    onFocus={() => setFocusedRowId(row.id)}
                    onBlur={() => setTimeout(() => setFocusedRowId(null), 120)}
                    onChange={(e) => updateRow(row.id, { key: e.target.value })}
                    placeholder={keyPlaceholder}
                    className="w-full rounded border border-transparent px-1.5 py-1 outline-none focus:border-[var(--vz-ink)]"
                  />
                  {headerMatches.length > 0 && (
                    <div
                      onMouseDown={(e) => e.preventDefault()}
                      className="vz-panel absolute left-0 top-7 z-40 max-h-48 w-72 overflow-y-auto rounded-md p-1"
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
                          className="flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left hover:bg-[#FDE047]/40"
                        >
                          <span className="font-bold">{tpl.key}</span>
                          <span className="rounded bg-[#5CE1E6] px-1 text-[10px] font-black text-[#111111]">
                            {tpl.category}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <input
                  value={row.value}
                  onChange={(e) => updateRow(row.id, { value: e.target.value })}
                  placeholder={valuePlaceholder}
                  className="rounded border border-transparent px-1.5 py-1 outline-none focus:border-[var(--vz-ink)]"
                />
                <button
                  type="button"
                  aria-label="Delete row"
                  onClick={() => removeRow(row.id)}
                  className="rounded p-1 text-[var(--vz-muted)] hover:text-[#FB7185]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={addRow}
            className="mt-2 flex w-fit items-center gap-1 rounded border border-[var(--vz-divider)] px-2 py-1 font-bold hover:border-[var(--vz-ink)]"
          >
            <Plus className="h-3.5 w-3.5" /> Add Row
          </button>
        </>
      )}
    </div>
  );
}
