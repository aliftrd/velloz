import { useEffect, useMemo, useState } from "react";
import { Layers, PlusCircle, Search, Settings, Upload } from "lucide-react";
import { methodBadgeStyle } from "../../lib/theme";
import { isStandaloneCollection } from "../../store/defaults";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { RequestItem } from "../../types/velloz";

type FilterCategory = "all" | "requests" | "collections" | "environments" | "actions";

interface PaletteItem {
  id: string;
  category: Exclude<FilterCategory, "all">;
  badge?: string;
  label: string;
  subtitle: string;
  shortcut?: string;
  onSelect: () => void;
}

export function CommandPaletteModal() {
  const {
    commandPaletteOpen,
    setCommandPaletteOpen,
    collections,
    environments,
    openOrFocusRequestTab,
    openNewTab,
    setActiveEnvironment,
    setActiveSidebarView,
    setEnvModalOpen,
    setImportModalOpen,
    setSettingsModalOpen,
  } = useWorkbenchStore();

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<FilterCategory>("all");
  const [selectedIdx, setSelectedIdx] = useState(0);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    for (const col of collections) {
      const standalone = isStandaloneCollection(col);
      if (!standalone) {
        list.push({
          id: `col-${col.id}`,
          category: "collections",
          badge: "COL",
          label: col.name,
          subtitle: "Collection",
          onSelect: () => setActiveSidebarView("collections"),
        });
      }

      const addReq = (r: RequestItem, folderName?: string, folderId?: string | null) => {
        const badge =
          r.protocol === "graphql"
            ? "GQL"
            : r.protocol === "websocket"
              ? "WS"
              : r.protocol === "sse"
                ? "SSE"
                : r.method;
        const baseLabel = standalone ? "Standalone" : col.name;
        list.push({
          id: `req-${r.id}`,
          category: "requests",
          badge,
          label: r.name || r.url,
          subtitle: folderName ? `${baseLabel} · ${folderName}` : baseLabel,
          onSelect: () => openOrFocusRequestTab(r, col.id, folderId ?? null),
        });
      };

      col.requests.forEach((r) => addReq(r));
      col.folders.forEach((f) => {
        f.requests.forEach((r) => addReq(r, f.name, f.id));
      });
    }

    for (const env of environments) {
      list.push({
        id: `env-${env.id}`,
        category: "environments",
        badge: "ENV",
        label: env.name,
        subtitle: `${env.variables.length} variables · Activate`,
        onSelect: () => setActiveEnvironment(env.id),
      });
    }

    list.push(
      {
        id: "act-new-req",
        category: "actions",
        label: "Create New HTTP Request",
        subtitle: "Action",
        shortcut: "CMD + N",
        onSelect: () => openNewTab("http"),
      },
      {
        id: "act-switch-env",
        category: "actions",
        label: "Switch / Quick-Edit Environment",
        subtitle: "Action",
        shortcut: "CMD + E",
        onSelect: () => setEnvModalOpen(true),
      },
      {
        id: "act-import",
        category: "actions",
        label: "Import cURL / Velloz JSON / OpenAPI",
        subtitle: "Action",
        shortcut: "CMD + I",
        onSelect: () => setImportModalOpen(true),
      },
      {
        id: "act-settings",
        category: "actions",
        label: "Open Workspace Settings",
        subtitle: "Action",
        onSelect: () => setSettingsModalOpen(true),
      },
    );

    return list;
  }, [
    collections,
    environments,
    openOrFocusRequestTab,
    openNewTab,
    setActiveEnvironment,
    setActiveSidebarView,
    setEnvModalOpen,
    setImportModalOpen,
    setSettingsModalOpen,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        (item.badge ?? "").toLowerCase().includes(q)
      );
    });
  }, [items, query, category]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, category, commandPaletteOpen]);

  useEffect(() => {
    if (!commandPaletteOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCommandPaletteOpen(false);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && filtered[selectedIdx]) {
        e.preventDefault();
        filtered[selectedIdx].onSelect();
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [commandPaletteOpen, filtered, selectedIdx, setCommandPaletteOpen]);

  if (!commandPaletteOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/35 p-4 pt-20 backdrop-blur-[2px]"
      onClick={() => setCommandPaletteOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        onClick={(e) => e.stopPropagation()}
        className="vz-modal flex w-full max-w-[600px] flex-col overflow-hidden rounded-3xl"
      >
        {/* Search Header */}
        <div className="flex items-center gap-3 border-b border-[var(--vz-border-card)] px-5 py-4">
          <Search className="h-4 w-4 shrink-0 text-[var(--vz-primary)]" strokeWidth={1.75} />
          <input
            autoFocus
            type="search"
            aria-label="Search commands, endpoints, collections"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search endpoints, collections, environments, or commands..."
            className="w-full bg-transparent text-sm font-medium text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none"
          />
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(false)}
            className="shrink-0 rounded-lg border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--vz-text-muted)]"
          >
            ESC
          </button>
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-5 py-3">
          {(
            [
              ["all", "All"],
              ["requests", "Requests"],
              ["collections", "Collections"],
              ["environments", "Environments"],
              ["actions", "Actions"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setCategory(id)}
              className={`rounded-xl px-3 py-1 text-xs font-semibold transition-colors ${
                category === id
                  ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                  : "border border-[var(--vz-border-card)] bg-[var(--vz-surface)] text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Results */}
        <div className="max-h-72 overflow-y-auto p-3">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--vz-text-muted)]">
              No matching endpoints or commands.
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              {filtered.map((item, idx) => {
                const active = idx === selectedIdx;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setSelectedIdx(idx)}
                    onClick={() => {
                      item.onSelect();
                      setCommandPaletteOpen(false);
                    }}
                    className={`flex items-center justify-between gap-3 rounded-2xl px-3 py-2 text-left transition-colors ${
                      active
                        ? "bg-[var(--vz-primary-soft)]"
                        : "hover:bg-[var(--vz-surface-subtle)]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {item.badge ? (
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                          style={methodBadgeStyle(item.badge)}
                        >
                          {item.badge}
                        </span>
                      ) : item.id === "act-new-req" ? (
                        <PlusCircle className="h-4 w-4 shrink-0 text-[var(--vz-primary)]" strokeWidth={1.75} />
                      ) : item.id === "act-switch-env" ? (
                        <Layers className="h-4 w-4 shrink-0 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                      ) : item.id === "act-import" ? (
                        <Upload className="h-4 w-4 shrink-0 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                      ) : (
                        <Settings className="h-4 w-4 shrink-0 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                      )}
                      <span
                        className={`truncate text-xs font-semibold ${
                          item.badge ? "font-mono" : ""
                        } ${active ? "text-[var(--vz-primary)]" : "text-[var(--vz-text-primary)]"}`}
                      >
                        {item.label}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-[var(--vz-text-muted)]">
                      {item.shortcut ?? item.subtitle}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-5 py-3 text-[11px] font-medium text-[var(--vz-text-muted)]">
          <div className="flex items-center gap-4">
            <span>↑↓ Navigate</span>
            <span>Enter Open</span>
            <span>ESC Close</span>
          </div>
          <span>Velloz Quick Jump</span>
        </div>
      </div>
    </div>
  );
}
