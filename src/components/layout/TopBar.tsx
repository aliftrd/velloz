import { useState } from "react";
import {
  ChevronDown,
  Cookie,
  Download,
  Menu,
  Moon,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Server,
  Settings,
  Sun,
  Trash2,
  Users,
} from "lucide-react";
import iconUrl from "../../assets/icon.png";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function TopBar() {
  const {
    theme,
    toggleTheme,
    alwaysOnTop,
    toggleAlwaysOnTop,
    workspaces,
    activeWorkspaceId,
    setActiveWorkspace,
    addWorkspace,
    deleteWorkspace,
    environments,
    activeEnvironmentId,
    openNewTab,
    setEnvModalOpen,
    setCookiesModalOpen,
    setImportModalOpen,
    setTeamModalOpen,
    setSettingsModalOpen,
  } = useWorkbenchStore();

  const [wsMenuOpen, setWsMenuOpen] = useState(false);
  const [newWsMode, setNewWsMode] = useState(false);
  const [newWsName, setNewWsName] = useState("");
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [secondaryMenuOpen, setSecondaryMenuOpen] = useState(false);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);
  const activeEnv = environments.find((e) => e.id === activeEnvironmentId);
  const varCount = activeEnv?.variables.filter((v) => v.enabled).length ?? 0;

  return (
    <header className="vz-panel vz-screentone flex h-13 items-center justify-between gap-2 px-3">
      <div className="flex items-center gap-2.5">
        <div className="flex items-center gap-2 font-black tracking-tight">
          <img
            src={iconUrl}
            alt="Velloz"
            className="h-7 w-7 rounded-sm border-2 border-[var(--vz-ink)]"
          />
          <span className="text-base">VELLOZ</span>
        </div>

        {newWsMode ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addWorkspace(newWsName);
              setNewWsName("");
              setNewWsMode(false);
            }}
            className="flex items-center gap-1"
          >
            <input
              autoFocus
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="Workspace name"
              className="w-36 rounded-md border-2 border-[var(--vz-ink)] bg-[var(--vz-panel)] px-2 py-1 text-xs font-semibold outline-none"
            />
            <button
              type="submit"
              className="vz-btn rounded-md bg-[#FDE047] px-2 py-1 text-xs font-black text-[#111111]"
            >
              OK
            </button>
            <button
              type="button"
              onClick={() => setNewWsMode(false)}
              className="vz-btn rounded-md bg-[var(--vz-panel)] px-2 py-1 text-xs font-bold"
            >
              ×
            </button>
          </form>
        ) : (
          <div className="relative">
            <button
              type="button"
              onClick={() => setWsMenuOpen((v) => !v)}
              className="vz-btn flex items-center gap-1.5 rounded-full bg-[var(--vz-panel)] px-3 py-1 text-xs font-bold"
            >
              <span>{activeWorkspace?.name ?? "Workspace"}</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
            {wsMenuOpen && (
              <div className="vz-panel absolute left-0 top-9 z-30 flex w-52 flex-col rounded-md p-1 text-xs font-semibold">
                {workspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => {
                      setActiveWorkspace(ws.id);
                      setWsMenuOpen(false);
                    }}
                    className={`rounded px-2 py-1.5 text-left ${
                      ws.id === activeWorkspaceId
                        ? "bg-[#FDE047] font-black text-[#111111]"
                        : "hover:bg-black/5"
                    }`}
                  >
                    {ws.name}
                  </button>
                ))}
                <div className="my-1 border-t border-[var(--vz-divider)]" />
                <button
                  type="button"
                  onClick={() => {
                    setWsMenuOpen(false);
                    setNewWsMode(true);
                  }}
                  className="rounded px-2 py-1.5 text-left hover:bg-[#FDE047]/40"
                >
                  + New Workspace...
                </button>
                {workspaces.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      deleteWorkspace(activeWorkspaceId);
                      setWsMenuOpen(false);
                    }}
                    className="flex items-center gap-1.5 rounded px-2 py-1.5 text-left text-[#FB7185] hover:bg-[#FB7185]/20"
                  >
                    <Trash2 className="h-3 w-3" /> Delete Workspace
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="relative">
          <button
            type="button"
            onClick={() => setNewMenuOpen((v) => !v)}
            className="vz-btn flex items-center gap-1 rounded-md bg-[#FDE047] px-2.5 py-1 text-xs font-black text-[#111111]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New</span>
            <ChevronDown className="h-3 w-3" />
          </button>
          {newMenuOpen && (
            <div className="vz-panel absolute left-0 top-9 z-30 flex w-44 flex-col rounded-md p-1 text-xs font-semibold">
              {(["http", "graphql", "websocket", "sse", "runner"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => {
                    openNewTab(kind);
                    setNewMenuOpen(false);
                  }}
                  className="flex items-center gap-1.5 rounded px-2 py-1.5 text-left uppercase hover:bg-[#FDE047]/40"
                >
                  {kind === "runner" && <Play className="h-3 w-3" />}
                  {kind === "runner" ? "Collection Runner" : `${kind} Request`}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setImportModalOpen(true)}
          className="vz-btn flex items-center gap-1 rounded-md bg-[var(--vz-panel)] px-2.5 py-1 text-xs font-bold"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Import</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setEnvModalOpen(true)}
          className="vz-btn rounded-md bg-[#1E1B2E] px-2.5 py-1 text-xs font-bold text-white"
        >
          Vars ({varCount})
        </button>

        <button
          type="button"
          onClick={() => setEnvModalOpen(true)}
          className="vz-btn flex items-center gap-1.5 rounded-md bg-[#5CE1E6] px-2.5 py-1 text-xs font-black text-[#111111]"
        >
          <span>{activeEnv?.name ?? "No Environment"}</span>
          <ChevronDown className="h-3.5 w-3.5" />
        </button>

        <div className="relative">
          <button
            type="button"
            aria-label="Secondary menu"
            onClick={() => setSecondaryMenuOpen((v) => !v)}
            className="vz-btn flex items-center gap-1 rounded-md bg-[var(--vz-panel)] px-2.5 py-1 text-xs font-bold"
          >
            <Menu className="h-3.5 w-3.5" />
            <span>Menu</span>
          </button>
          {secondaryMenuOpen && (
            <div className="vz-panel absolute right-0 top-9 z-30 flex w-48 flex-col rounded-md p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setTeamModalOpen(true);
                  setSecondaryMenuOpen(false);
                }}
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#C4B5FD]/30"
              >
                <Users className="h-3.5 w-3.5" /> Team Sync
              </button>
              <button
                type="button"
                onClick={() => {
                  openNewTab("mcp", "MCP Server");
                  setSecondaryMenuOpen(false);
                }}
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#C4B5FD]/30"
              >
                <Server className="h-3.5 w-3.5" /> MCP Server
              </button>
              <button
                type="button"
                onClick={() => {
                  setCookiesModalOpen(true);
                  setSecondaryMenuOpen(false);
                }}
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#C4B5FD]/30"
              >
                <Cookie className="h-3.5 w-3.5" /> Cookies
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleAlwaysOnTop();
                  setSecondaryMenuOpen(false);
                }}
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#C4B5FD]/30"
              >
                <Pin className="h-3.5 w-3.5" /> {alwaysOnTop ? "Unpin Window" : "Always on Top"}
              </button>
              <button
                type="button"
                onClick={() => setSecondaryMenuOpen(false)}
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#C4B5FD]/30"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh Workspace
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleTheme();
                  setSecondaryMenuOpen(false);
                }}
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#C4B5FD]/30"
              >
                {theme === "light" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
                {theme === "light" ? "Dark Ink Mode" : "Light Mode"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setSettingsModalOpen(true);
                  setSecondaryMenuOpen(false);
                }}
                className="flex items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-[#C4B5FD]/30"
              >
                <Settings className="h-3.5 w-3.5" /> Settings
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
