import { Clock, Cpu, FolderKanban, Layers, Server } from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { SidebarView } from "../../types/velloz";
import { CollectionTree } from "./CollectionTree";
import { HistoryPanel } from "./HistoryPanel";
import { MocksPanel } from "./MocksPanel";

const RAIL_ITEMS: { id: SidebarView; label: string; icon: typeof FolderKanban }[] = [
  { id: "collections", label: "Collections", icon: FolderKanban },
  { id: "environments", label: "Environments", icon: Layers },
  { id: "mocks", label: "Mocks", icon: Server },
  { id: "history", label: "History", icon: Clock },
  { id: "mcp", label: "MCP", icon: Cpu },
];

export function Sidebar() {
  const { activeSidebarView, setActiveSidebarView, environments, activeEnvironmentId, setActiveEnvironment } =
    useWorkbenchStore();

  return (
    <aside className="vz-panel flex h-full w-72 shrink-0 overflow-hidden">
      <nav
        aria-label="Sidebar navigation"
        className="flex w-13 flex-col items-center gap-1.5 border-r border-[var(--vz-divider)] py-2"
      >
        {RAIL_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeSidebarView === id;
          return (
            <button
              key={id}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={active}
              onClick={() => setActiveSidebarView(id)}
              className={`flex h-9 w-9 items-center justify-center rounded-md border-2 transition ${
                active
                  ? "border-[var(--vz-ink)] bg-[#5CE1E6] text-[#111111]"
                  : "border-transparent hover:border-[var(--vz-divider)]"
              }`}
            >
              <Icon className="h-4 w-4" />
            </button>
          );
        })}
      </nav>

      <div className="flex flex-1 flex-col overflow-hidden">
        {activeSidebarView === "collections" && <CollectionTree />}
        {activeSidebarView === "environments" && (
          <div className="p-3 text-xs">
            <h2 className="mb-2 font-black uppercase tracking-wide">Environments</h2>
            <ul className="space-y-1">
              {environments.map((env) => (
                <li key={env.id}>
                  <button
                    type="button"
                    onClick={() => setActiveEnvironment(env.id)}
                    className={`w-full rounded px-2 py-1.5 text-left font-semibold ${
                      env.id === activeEnvironmentId
                        ? "bg-[#6EE7B7] text-[#111111]"
                        : "hover:bg-black/5"
                    }`}
                  >
                    {env.name} ({env.variables.length} vars)
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {activeSidebarView === "mocks" && <MocksPanel />}
        {activeSidebarView === "history" && <HistoryPanel />}
        {activeSidebarView === "mcp" && (
          <div className="p-3 text-xs">
            <h2 className="mb-2 font-black uppercase tracking-wide">Embedded MCP Server</h2>
            <p className="text-[var(--vz-muted)]">
              16 built-in <code>velloz_*</code> tools available over HTTP, SSE, or standalone{" "}
              <code>velloz-mcp</code> stdio binary.
            </p>
          </div>
        )}
      </div>
    </aside>
  );
}
