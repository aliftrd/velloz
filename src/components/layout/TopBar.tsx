import { useEffect, useRef, useState } from "react";
import {
  Braces,
  Briefcase,
  ChevronDown,
  Columns2,
  Cookie,
  FolderPlus,
  Layers,
  Pin,
  Plus,
  Rows2,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function TopBar() {
  const {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspace,
    addWorkspace,
    deleteWorkspace,
    environments,
    activeEnvironmentId,
    openNewTab,
    createCollection,
    setActiveSidebarView,
    responseLayout,
    setResponseLayout,
    sidebarWidth,
    setSidebarWidth,
    alwaysOnTop,
    toggleAlwaysOnTop,
    setCommandPaletteOpen,
    setVarsInspectorOpen,
    setEnvModalOpen,
    setCookiesModalOpen,
    setImportModalOpen,
    setTeamModalOpen,
    requestConfirm,
  } = useWorkbenchStore();

  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [newWsMode, setNewWsMode] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setWsMenuOpen(false);
        setNewMenuOpen(false);
        setLayoutMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);

  return (
    <header
      ref={headerRef}
      className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-5"
    >
      {/* Left: Workspace Switcher + Global Search */}
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {newWsMode ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addWorkspace(newWsName);
              setNewWsName("");
              setNewWsMode(false);
            }}
            className="flex items-center gap-1.5"
          >
            <input
              autoFocus
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="Workspace name..."
              className="h-9 w-40 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs font-medium text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
            />
            <button
              type="submit"
              className="vz-btn-primary h-9 rounded-full px-3 text-xs font-semibold"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setNewWsMode(false)}
              className="vz-btn-pill h-9 rounded-full px-3 text-xs font-semibold"
            >
              Cancel
            </button>
          </form>
        ) : (
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setWsMenuOpen((v) => !v);
                setNewMenuOpen(false);
                setLayoutMenuOpen(false);
              }}
              className="inline-flex h-9 items-center gap-2 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 transition-colors duration-150 hover:bg-[var(--vz-primary-soft)]"
            >
              <Briefcase className="h-4 w-4 text-[var(--vz-primary)]" strokeWidth={1.75} />
              <span className="text-xs font-semibold text-[var(--vz-text-primary)]">
                {activeWorkspace?.name ?? "Default Workspace"}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-[var(--vz-text-muted)]" strokeWidth={1.75} />
            </button>

            {wsMenuOpen && (
              <div className="vz-popover absolute left-0 top-11 z-40 flex w-56 flex-col gap-1 rounded-2xl p-2 text-xs">
                <div className="px-3 py-1 text-[11px] font-semibold text-[var(--vz-text-muted)]">
                  Workspaces
                </div>
                {workspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => {
                      setActiveWorkspace(ws.id);
                      setWsMenuOpen(false);
                    }}
                    className={`flex items-center justify-between rounded-xl px-3 py-2 text-left font-semibold transition-colors ${
                      ws.id === activeWorkspaceId
                        ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                        : "text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
                    }`}
                  >
                    <span className="truncate">{ws.name}</span>
                    {ws.id === activeWorkspaceId && (
                      <span className="h-2 w-2 rounded-full bg-[var(--vz-primary)]" />
                    )}
                  </button>
                ))}
                <div className="my-1 border-t border-[var(--vz-border-card)]" />
                <button
                  type="button"
                  onClick={() => {
                    setWsMenuOpen(false);
                    setNewWsMode(true);
                  }}
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-left font-semibold text-[var(--vz-primary)] hover:bg-[var(--vz-primary-soft)]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} /> New Workspace
                </button>
                {workspaces.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = activeWorkspaceId;
                      const targetName = activeWorkspace?.name ?? "this workspace";
                      setWsMenuOpen(false);
                      requestConfirm({
                        title: `Delete workspace "${targetName}"?`,
                        message: "This will permanently remove the workspace and switch to another available workspace.",
                        confirmLabel: "Delete",
                        onConfirm: () => deleteWorkspace(targetId),
                      });
                    }}
                    className="flex items-center gap-2 rounded-xl px-3 py-2 text-left font-semibold text-[var(--vz-danger-fg)] hover:bg-[var(--vz-danger-bg)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} /> Delete Workspace
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Global Search Input -> Command Palette (CMD + K) */}
        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          aria-label="Global search"
          className="flex h-9 w-full max-w-sm items-center gap-2 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] pl-3 pr-1.5 text-left transition-colors duration-150 hover:border-[var(--vz-primary-brand)]"
        >
          <Search className="h-4 w-4 shrink-0 text-[var(--vz-text-muted)]" strokeWidth={1.75} />
          <span className="flex-1 truncate text-xs font-medium text-[var(--vz-text-muted)]">
            Search endpoints, collections...
          </span>
          <span className="inline-flex h-6 shrink-0 items-center justify-center whitespace-nowrap rounded-md border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-2 font-mono text-[10px] font-semibold leading-none text-[var(--vz-text-muted)]">
            CMD + K
          </span>
        </button>
      </div>

      {/* Right: + New, Import, Active Env, Vars, Layout Preferences */}
      <div className="flex shrink-0 items-center gap-2">
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setNewMenuOpen((v) => !v);
              setWsMenuOpen(false);
              setLayoutMenuOpen(false);
            }}
            className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-semibold"
          >
            <Plus className="h-4 w-4" strokeWidth={1.75} />
            <span>New</span>
            <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>

          {newMenuOpen && (
            <div className="vz-popover absolute right-0 top-11 z-40 flex w-56 flex-col gap-1 rounded-2xl p-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  openNewTab("http");
                  setNewMenuOpen(false);
                }}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--vz-surface-subtle)]"
              >
                <span className="font-semibold text-[var(--vz-text-primary)]">HTTP Request</span>
                <span
                  className="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                  style={{ backgroundColor: "var(--vz-method-get-bg)", color: "var(--vz-method-get-fg)" }}
                >
                  REST
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  openNewTab("graphql");
                  setNewMenuOpen(false);
                }}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--vz-surface-subtle)]"
              >
                <span className="font-semibold text-[var(--vz-text-primary)]">GraphQL Request</span>
                <span
                  className="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                  style={{ backgroundColor: "var(--vz-graphql-bg)", color: "var(--vz-graphql-text)" }}
                >
                  GQL
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  openNewTab("websocket");
                  setNewMenuOpen(false);
                }}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--vz-surface-subtle)]"
              >
                <span className="font-semibold text-[var(--vz-text-primary)]">WebSocket</span>
                <span
                  className="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                  style={{ backgroundColor: "var(--vz-websocket-bg)", color: "var(--vz-websocket-text)" }}
                >
                  WS
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  openNewTab("sse");
                  setNewMenuOpen(false);
                }}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-left transition-colors hover:bg-[var(--vz-surface-subtle)]"
              >
                <span className="font-semibold text-[var(--vz-text-primary)]">SSE Stream</span>
                <span
                  className="rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold"
                  style={{ backgroundColor: "var(--vz-sse-bg)", color: "var(--vz-sse-text)" }}
                >
                  SSE
                </span>
              </button>
              <div className="my-1 border-t border-[var(--vz-border-card)]" />
              <button
                type="button"
                onClick={() => {
                  createCollection("New Collection");
                  setActiveSidebarView("collections");
                  setNewMenuOpen(false);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-left font-semibold text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <FolderPlus className="h-4 w-4 text-[var(--vz-primary)]" strokeWidth={1.75} />
                <span>Collection</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEnvModalOpen(true);
                  setNewMenuOpen(false);
                }}
                className="flex items-center gap-2 rounded-xl px-3 py-2 text-left font-semibold text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
              >
                <Layers className="h-4 w-4 text-[var(--vz-primary)]" strokeWidth={1.75} />
                <span>Environment</span>
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          title="Import Postman v2.1, OpenAPI, cURL"
          onClick={() => setImportModalOpen(true)}
          className="vz-btn-pill inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
        >
          <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Import</span>
        </button>

        <button
          type="button"
          onClick={() => setEnvModalOpen(true)}
          title="Switch or Quick-Edit Active Environment (CMD + E)"
          className="inline-flex h-9 items-center gap-2 rounded-full border border-[var(--vz-border-subtle)] px-3 text-xs font-semibold transition-colors duration-150"
          style={
            activeEnv
              ? { backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }
              : { backgroundColor: "var(--vz-surface-subtle)", color: "var(--vz-text-primary)" }
          }
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{
              backgroundColor: activeEnv ? "var(--vz-success-fg)" : "var(--vz-text-muted)",
            }}
          />
          <span>{activeEnv?.name ?? "No Env"}</span>
          <ChevronDown className="h-3.5 w-3.5 opacity-75" strokeWidth={1.75} />
        </button>

        <button
          type="button"
          aria-label="Variables quick inspector"
          onClick={() => setVarsInspectorOpen(true)}
          className="vz-btn-pill inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
        >
          <Braces className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Vars</span>
        </button>

        {/* Layout Preferences & Tools Popover */}
        <div className="relative">
          <button
            type="button"
            aria-label="Layout preferences"
            title="Layout & Tools"
            onClick={() => {
              setLayoutMenuOpen((v) => !v);
              setWsMenuOpen(false);
              setNewMenuOpen(false);
            }}
            className="vz-btn-pill inline-flex h-9 w-9 items-center justify-center rounded-full"
          >
            <SlidersHorizontal className="h-4 w-4" strokeWidth={1.75} />
          </button>

          {layoutMenuOpen && (
            <div className="vz-popover absolute right-0 top-11 z-40 flex w-64 flex-col gap-3 rounded-2xl p-4 text-xs">
              <div className="flex flex-col gap-2">
                <span className="text-[11px] font-semibold text-[var(--vz-text-muted)]">
                  Response Position
                </span>
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-1">
                  <button
                    type="button"
                    aria-pressed={responseLayout === "right"}
                    onClick={() => setResponseLayout("right")}
                    className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      responseLayout === "right"
                        ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                        : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" strokeWidth={1.75} /> Right
                  </button>
                  <button
                    type="button"
                    aria-pressed={responseLayout === "bottom"}
                    onClick={() => setResponseLayout("bottom")}
                    className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      responseLayout === "bottom"
                        ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                        : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                    }`}
                  >
                    <Rows2 className="h-3.5 w-3.5" strokeWidth={1.75} /> Bottom
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 border-t border-[var(--vz-border-card)] pt-3">
                <span className="text-[11px] font-semibold text-[var(--vz-text-muted)]">
                  Sidebar Size
                </span>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-1">
                  {[
                    { label: "Compact", px: 240 },
                    { label: "Default", px: 270 },
                    { label: "Wide", px: 340 },
                  ].map((preset) => (
                    <button
                      key={preset.px}
                      type="button"
                      onClick={() => setSidebarWidth(preset.px)}
                      className={`h-8 rounded-lg text-xs font-semibold transition-colors ${
                        Math.abs(sidebarWidth - preset.px) < 15
                          ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                          : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1 border-t border-[var(--vz-border-card)] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setCookiesModalOpen(true);
                    setLayoutMenuOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-left font-semibold text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
                >
                  <Cookie className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                  Cookie Manager
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTeamModalOpen(true);
                    setLayoutMenuOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-left font-semibold text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
                >
                  <Users className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                  Team &amp; Git Sync
                </button>
                <button
                  type="button"
                  onClick={() => {
                    toggleAlwaysOnTop();
                    setLayoutMenuOpen(false);
                  }}
                  className="flex items-center justify-between rounded-xl px-2.5 py-2 text-left font-semibold text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
                >
                  <span className="flex items-center gap-2">
                    <Pin className="h-3.5 w-3.5 text-[var(--vz-text-secondary)]" strokeWidth={1.75} />
                    Always on Top
                  </span>
                  <span className="font-mono text-[10px] text-[var(--vz-primary)]">
                    {alwaysOnTop ? "ON" : "OFF"}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
