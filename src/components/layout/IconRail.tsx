import {
  Clock,
  Cpu,
  Folder,
  Layers,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Server,
  Settings,
  Sun,
  Workflow,
} from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { SidebarView } from "../../types/velloz";
import { PingoMascot } from "../shared/PingoMascot";

const NAV_ITEMS: { id: SidebarView; label: string; icon: typeof Folder }[] = [
  { id: "collections", label: "Collections", icon: Folder },
  { id: "flows", label: "Flows", icon: Workflow },
  { id: "environments", label: "Environments", icon: Layers },
  { id: "mocks", label: "Mocks", icon: Server },
  { id: "history", label: "History", icon: Clock },
  { id: "runner", label: "Runner", icon: PlayCircle },
  { id: "mcp", label: "MCP Server", icon: Cpu },
];

export function IconRail() {
  const {
    activeSidebarView,
    setActiveSidebarView,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    theme,
    toggleTheme,
    setSettingsModalOpen,
  } = useWorkbenchStore();

  const hasCollapsibleSidebar =
    activeSidebarView === "collections" ||
    activeSidebarView === "flows" ||
    activeSidebarView === "runner";

  return (
    <aside
      aria-label="Primary Navigation Rail"
      className="relative z-30 flex h-full w-16 shrink-0 flex-col items-center justify-between border-r border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-2 py-3"
    >
      <div className="flex flex-col items-center gap-4">
        {/* Pingo Penguin Vector Emblem (36x36) */}
        <button
          type="button"
          onClick={() => setActiveSidebarView("collections")}
          aria-label="Velloz Workspace"
          title="Velloz — Local API Studio"
          className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[var(--vz-border-card)] shadow-[0_4px_12px_rgba(37,137,255,0.18)] transition-transform duration-150 hover:scale-105"
        >
          <PingoMascot variant="emblem" size={36} label="Pingo penguin emblem" />
        </button>

        {/* Primary Rail Items with Right-Aligned Tooltips */}
        <nav aria-label="Primary Navigation" className="flex flex-col items-center gap-1.5">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeSidebarView === id;
            return (
              <div key={id} className="group relative flex items-center">
                <button
                  type="button"
                  aria-label={label}
                  aria-current={active ? "page" : undefined}
                  title={label}
                  onClick={() => setActiveSidebarView(id)}
                  className={`flex h-10 w-10 items-center justify-center rounded-2xl transition-colors duration-150 ${
                    active
                      ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                      : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.75} />
                </button>
                <span
                  role="tooltip"
                  className="vz-popover pointer-events-none absolute left-12 z-50 whitespace-nowrap rounded-xl px-2.5 py-1 text-xs font-semibold text-[var(--vz-text-primary)] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                >
                  {label}
                </span>
              </div>
            );
          })}
        </nav>
      </div>

      {/* Rail Footer Utilities */}
      <div className="flex flex-col items-center gap-1.5">
        {hasCollapsibleSidebar && (
          <div className="group relative flex items-center">
            <button
              type="button"
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={sidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
              onClick={toggleSidebarCollapsed}
              className="inline-flex h-10 w-10 items-center justify-center rounded-2xl text-[var(--vz-text-secondary)] transition-colors duration-150 hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="h-5 w-5" strokeWidth={1.75} />
              ) : (
                <PanelLeftClose className="h-5 w-5" strokeWidth={1.75} />
              )}
            </button>
            <span
              role="tooltip"
              className="vz-popover pointer-events-none absolute left-12 z-50 whitespace-nowrap rounded-xl px-2.5 py-1 text-xs font-semibold text-[var(--vz-text-primary)] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
            >
              {sidebarCollapsed ? "Expand Sidebar" : "Collapse Sidebar"}
            </span>
          </div>
        )}

        <div className="group relative flex items-center">
          <button
            type="button"
            aria-label="Toggle color theme"
            title={theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode"}
            onClick={toggleTheme}
            className="inline-flex h-10 w-10 items-center justify-center rounded-2xl text-[var(--vz-text-secondary)] transition-colors duration-150 hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            {theme === "light" ? (
              <Sun className="h-5 w-5" strokeWidth={1.75} />
            ) : (
              <Moon className="h-5 w-5" strokeWidth={1.75} />
            )}
          </button>
          <span
            role="tooltip"
            className="vz-popover pointer-events-none absolute left-12 z-50 whitespace-nowrap rounded-xl px-2.5 py-1 text-xs font-semibold text-[var(--vz-text-primary)] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
          >
            {theme === "light" ? "Dark Mode" : "Light Mode"}
          </span>
        </div>

        <div className="group relative flex items-center">
          <button
            type="button"
            aria-label="Workspace settings"
            title="Workspace Settings"
            onClick={() => setSettingsModalOpen(true)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-2xl text-[var(--vz-text-secondary)] transition-colors duration-150 hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <Settings className="h-5 w-5" strokeWidth={1.75} />
          </button>
          <span
            role="tooltip"
            className="vz-popover pointer-events-none absolute left-12 z-50 whitespace-nowrap rounded-xl px-2.5 py-1 text-xs font-semibold text-[var(--vz-text-primary)] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
          >
            Settings
          </span>
        </div>

        <div
          title="Local Workspace · Dev"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--vz-primary)] text-xs font-semibold text-[var(--vz-on-primary)]"
        >
          Dev
        </div>
      </div>
    </aside>
  );
}
