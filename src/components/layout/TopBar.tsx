import { useEffect, useRef, useState } from "react";
import {
  Braces,
  Briefcase,
  Check,
  ChevronDown,
  Columns2,
  Cookie,
  FolderPlus,
  Layers,
  LogOut,
  Pencil,
  Pin,
  Plus,
  Rows2,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import { googleAuthLogout } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function TopBar() {
  const {
    workspaces,
    activeWorkspaceId,
    setActiveWorkspace,
    addWorkspace,
    renameWorkspace,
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
    teamStatus,
    authUser,
    setAuthUser,
  } = useWorkbenchStore();

  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [newWsMode, setNewWsMode] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [renamingWsId, setRenamingWsId] = useState<string | null>(null);
  const [renameWsDraft, setRenameWsDraft] = useState("");
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);

  const closeWsMenu = () => {
    setWsMenuOpen(false);
    setNewWsMode(false);
    setNewWsName("");
    setRenamingWsId(null);
    setRenameWsDraft("");
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        closeWsMenu();
        setNewMenuOpen(false);
        setLayoutMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeWsMenu();
        setNewMenuOpen(false);
        setLayoutMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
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
        <div className="relative shrink-0">
          <button
            type="button"
            aria-label="Switch workspace"
            aria-expanded={wsMenuOpen}
            onClick={() => {
              if (wsMenuOpen) {
                closeWsMenu();
              } else {
                setWsMenuOpen(true);
                setNewMenuOpen(false);
                setLayoutMenuOpen(false);
              }
            }}
            className={`inline-flex h-9 items-center gap-2 rounded-full border px-3 transition-colors duration-150 ${
              wsMenuOpen
                ? "border-[var(--vz-primary-brand)] bg-[var(--vz-primary-soft)]"
                : "border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] hover:bg-[var(--vz-primary-soft)]"
            }`}
          >
            <Briefcase className="h-4 w-4 text-[var(--vz-primary)]" strokeWidth={1.75} />
            <span className="max-w-[160px] truncate text-xs font-semibold text-[var(--vz-text-primary)]">
              {activeWorkspace?.name ?? "Default Workspace"}
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 text-[var(--vz-text-muted)] transition-transform duration-150 ${
                wsMenuOpen ? "rotate-180" : ""
              }`}
              strokeWidth={1.75}
            />
          </button>

          {wsMenuOpen && (
            <div
              role="dialog"
              aria-label="Workspaces menu"
              className="vz-popover absolute left-0 top-11 z-40 flex w-72 flex-col gap-1.5 rounded-2xl p-2 text-xs"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-2.5 pt-1">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--vz-text-muted)]">
                  Workspaces
                </span>
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--vz-surface-subtle)] px-1.5 font-mono text-[10px] font-semibold text-[var(--vz-text-secondary)]">
                  {workspaces.length}
                </span>
              </div>

              {/* Workspace Rows */}
              <div className="flex max-h-60 flex-col gap-1 overflow-y-auto pr-0.5">
                {workspaces.map((ws) => {
                  const isActive = ws.id === activeWorkspaceId;
                  const isRenaming = renamingWsId === ws.id;

                  if (isRenaming) {
                    return (
                      <form
                        key={ws.id}
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (renameWsDraft.trim()) {
                            renameWorkspace(ws.id, renameWsDraft);
                          }
                          setRenamingWsId(null);
                          setRenameWsDraft("");
                        }}
                        className="flex items-center gap-1 rounded-xl border border-[var(--vz-primary-brand)] bg-[var(--vz-surface)] p-1"
                      >
                        <input
                          autoFocus
                          aria-label={`Rename workspace ${ws.name}`}
                          value={renameWsDraft}
                          onChange={(e) => setRenameWsDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") {
                              e.stopPropagation();
                              setRenamingWsId(null);
                              setRenameWsDraft("");
                            }
                          }}
                          className="h-7 min-w-0 flex-1 bg-transparent px-2 text-xs font-semibold text-[var(--vz-text-primary)] outline-none"
                        />
                        <button
                          type="submit"
                          aria-label="Save workspace name"
                          title="Save"
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--vz-primary-soft)] text-[var(--vz-primary)] transition-colors hover:bg-[var(--vz-primary)] hover:text-[var(--vz-on-primary)]"
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={2} />
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel rename"
                          title="Cancel"
                          onClick={() => {
                            setRenamingWsId(null);
                            setRenameWsDraft("");
                          }}
                          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--vz-text-muted)] transition-colors hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
                        >
                          <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </form>
                    );
                  }

                  return (
                    <div
                      key={ws.id}
                      className={`group flex items-center gap-1.5 rounded-xl px-2 py-1.5 transition-colors ${
                        isActive
                          ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                          : "text-[var(--vz-text-primary)] hover:bg-[var(--vz-surface-subtle)]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveWorkspace(ws.id);
                          closeWsMenu();
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                            isActive
                              ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-xs"
                              : "bg-[var(--vz-surface-subtle)] text-[var(--vz-text-muted)] group-hover:bg-[var(--vz-surface)]"
                          }`}
                        >
                          <Briefcase className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-xs font-semibold">{ws.name}</span>
                          <span className="text-[10px] font-medium capitalize text-[var(--vz-text-muted)]">
                            {ws.mode ?? "personal"}
                          </span>
                        </div>
                      </button>

                      {/* Row actions: Rename & Delete (visible on hover/focus, check badge when active & idle) */}
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          aria-label={`Rename workspace ${ws.name}`}
                          title="Rename workspace"
                          onClick={(e) => {
                            e.stopPropagation();
                            setNewWsMode(false);
                            setRenamingWsId(ws.id);
                            setRenameWsDraft(ws.name);
                          }}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--vz-text-muted)] opacity-0 transition-all hover:bg-[var(--vz-surface)] hover:text-[var(--vz-primary)] group-hover:opacity-100 group-focus-within:opacity-100"
                        >
                          <Pencil className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                        {workspaces.length > 1 && (
                          <button
                            type="button"
                            aria-label={`Delete workspace ${ws.name}`}
                            title="Delete workspace"
                            onClick={(e) => {
                              e.stopPropagation();
                              const targetId = ws.id;
                              const targetName = ws.name;
                              closeWsMenu();
                              requestConfirm({
                                title: `Delete workspace "${targetName}"?`,
                                message:
                                  "This will permanently delete the workspace and all collections, environments, and history inside it.",
                                confirmLabel: "Delete",
                                onConfirm: () => deleteWorkspace(targetId),
                              });
                            }}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--vz-text-muted)] opacity-0 transition-all hover:bg-[var(--vz-danger-bg)] hover:text-[var(--vz-danger-fg)] group-hover:opacity-100 group-focus-within:opacity-100"
                          >
                            <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                          </button>
                        )}
                        {isActive && (
                          <Check
                            className="ml-0.5 h-3.5 w-3.5 shrink-0 text-[var(--vz-primary)]"
                            strokeWidth={2.25}
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-[var(--vz-border-card)]" />

              {/* In-Popover New Workspace Creator */}
              {newWsMode ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newWsName.trim()) return;
                    addWorkspace(newWsName);
                    closeWsMenu();
                  }}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2"
                >
                  <input
                    autoFocus
                    aria-label="New workspace name"
                    value={newWsName}
                    onChange={(e) => setNewWsName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        setNewWsMode(false);
                        setNewWsName("");
                      }
                    }}
                    placeholder="Workspace name..."
                    className="h-8 w-full rounded-lg border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-2.5 text-xs font-medium text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none focus:border-[var(--vz-primary-brand)]"
                  />
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setNewWsMode(false);
                        setNewWsName("");
                      }}
                      className="vz-btn-pill h-7 rounded-full px-3 text-[11px] font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={!newWsName.trim()}
                      className="vz-btn-primary h-7 rounded-full px-3 text-[11px] font-semibold disabled:opacity-40"
                    >
                      Create
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setRenamingWsId(null);
                    setNewWsMode(true);
                  }}
                  className="flex h-8 items-center justify-center gap-1.5 rounded-xl bg-[var(--vz-primary-soft)] px-3 text-xs font-semibold text-[var(--vz-primary)] transition-colors hover:bg-[var(--vz-primary)] hover:text-[var(--vz-on-primary)]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>New Workspace</span>
                </button>
              )}
            </div>
          )}
        </div>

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

        <button
          type="button"
          aria-label="Team sync status"
          title={`Team Sync: ${teamStatus?.status ?? "offline"}`}
          onClick={() => setTeamModalOpen(true)}
          className="vz-btn-pill inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold"
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{
              backgroundColor:
                teamStatus?.status === "connected"
                  ? "var(--vz-success-fg)"
                  : teamStatus?.status === "connecting" || teamStatus?.status === "reconnecting"
                    ? "#f59e0b"
                    : teamStatus?.status === "unauthorized"
                      ? "var(--vz-danger-fg)"
                      : "var(--vz-text-muted)",
            }}
          />
          <Users className="h-3.5 w-3.5" strokeWidth={1.75} />
          {teamStatus && teamStatus.conflicts.length > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 text-[10px] font-bold text-white">
              {teamStatus.conflicts.length}
            </span>
          )}
        </button>

        {authUser && (
          <div
            title={authUser.email}
            className="hidden h-9 max-w-[160px] items-center rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs font-semibold text-[var(--vz-text-primary)] md:inline-flex"
          >
            <span className="truncate">{authUser.name}</span>
          </div>
        )}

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
                {authUser && (
                  <div className="mt-1 flex items-center justify-between gap-2 border-t border-[var(--vz-border-card)] pt-2">
                    <div className="min-w-0">
                      <div className="truncate text-[11px] font-semibold text-[var(--vz-text-primary)]">
                        {authUser.name}
                      </div>
                      <div className="truncate text-[10px] text-[var(--vz-text-muted)]">
                        {authUser.email}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Sign out"
                      onClick={() => {
                        setLayoutMenuOpen(false);
                        void googleAuthLogout().finally(() => setAuthUser(null));
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--vz-danger-fg)] hover:bg-[var(--vz-danger-bg)]"
                    >
                      <LogOut className="h-3 w-3" strokeWidth={1.75} />
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
