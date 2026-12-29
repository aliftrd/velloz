import { useEffect, useRef, useState } from "react";
import {
  Clock,
  Cpu,
  Folder,
  Layers,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PlayCircle,
  Server,
  Settings,
  Sun,
  Workflow,
} from "lucide-react";
import { googleAuthLogout } from "../../lib/tauri";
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
    authUser,
    setAuthUser,
  } = useWorkbenchStore();

  const [accountOpen, setAccountOpen] = useState(false);
  const [imgError, setImgError] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setImgError(false);
  }, [authUser?.picture]);

  useEffect(() => {
    if (!accountOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAccountOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [accountOpen]);

  const userInitials = (authUser?.name || authUser?.email || "U")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  const showPicture = Boolean(authUser?.picture && !imgError);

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
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors duration-150 ${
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
              title={sidebarCollapsed ? "Expand Sidebar (CMD + B)" : "Collapse Sidebar (CMD + B)"}
              onClick={toggleSidebarCollapsed}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--vz-text-secondary)] transition-colors duration-150 hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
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
              {sidebarCollapsed ? "Expand Sidebar (CMD + B)" : "Collapse Sidebar (CMD + B)"}
            </span>
          </div>
        )}

        <div className="group relative flex items-center">
          <button
            type="button"
            aria-label="Toggle color theme"
            title={theme === "light" ? "Switch to Dark Mode" : "Switch to Light Mode"}
            onClick={toggleTheme}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--vz-text-secondary)] transition-colors duration-150 hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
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
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-[var(--vz-text-secondary)] transition-colors duration-150 hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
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

        <div ref={accountRef} className="group relative flex items-center">
          <button
            type="button"
            aria-label="User account"
            aria-expanded={accountOpen}
            title={authUser ? `${authUser.name} (${authUser.email})` : "Account"}
            onClick={() => setAccountOpen((v) => !v)}
            className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--vz-border-card)] bg-[var(--vz-primary)] text-xs font-semibold text-[var(--vz-on-primary)] transition-transform duration-150 hover:scale-105"
          >
            {showPicture ? (
              <img
                src={authUser?.picture ?? ""}
                alt={authUser?.name ?? "Google avatar"}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <span>{userInitials}</span>
            )}
          </button>

          {!accountOpen && authUser && (
            <span
              role="tooltip"
              className="vz-popover pointer-events-none absolute left-12 z-50 whitespace-nowrap rounded-xl px-2.5 py-1 text-xs font-semibold text-[var(--vz-text-primary)] opacity-0 transition-opacity duration-150 group-hover:opacity-100"
            >
              {authUser.name}
            </span>
          )}

          {accountOpen && authUser && (
            <div
              role="menu"
              aria-label="Account menu"
              className="vz-popover absolute bottom-0 left-12 z-50 flex w-60 flex-col gap-3 rounded-2xl p-3.5 text-xs"
            >
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--vz-primary)] text-xs font-semibold text-[var(--vz-on-primary)]">
                  {showPicture ? (
                    <img
                      src={authUser.picture ?? ""}
                      alt={authUser.name}
                      referrerPolicy="no-referrer"
                      onError={() => setImgError(true)}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span>{userInitials}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate font-bold text-[var(--vz-text-primary)]">
                    {authUser.name}
                  </div>
                  <div className="truncate text-[11px] text-[var(--vz-text-muted)]">
                    {authUser.email}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="menuitem"
                aria-label="Sign out"
                onClick={() => {
                  setAccountOpen(false);
                  void googleAuthLogout().finally(() => setAuthUser(null));
                }}
                className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-xl font-semibold transition-colors"
                style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                Sign Out
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
