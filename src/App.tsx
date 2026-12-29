import { useEffect } from "react";
import { Plus } from "lucide-react";
import { ConsoleDrawer } from "./components/layout/ConsoleDrawer";
import { IconRail } from "./components/layout/IconRail";
import { TabBar } from "./components/layout/TabBar";
import { TopBar } from "./components/layout/TopBar";
import {
  CodeGenModal,
  CommandPaletteModal,
  ConfirmDialog,
  CookiesModal,
  EnvSwitcherModal,
  GitSyncModal,
  ImportModal,
  SettingsModal,
  VariablesInspectorModal,
} from "./components/modals";
import { PingoMascot } from "./components/shared/PingoMascot";
import { SidebarResizer } from "./components/shared/SidebarResizer";
import { ToastContainer } from "./components/shared/ToastContainer";
import { CollectionTree } from "./components/sidebar/CollectionTree";
import { FlowsView } from "./components/flows/FlowsView";
import { EnvironmentsView } from "./components/views/EnvironmentsView";
import { HistoryView } from "./components/views/HistoryView";
import { McpView } from "./components/views/McpView";
import { MocksView } from "./components/views/MocksView";
import { RunnerView } from "./components/views/RunnerView";
import { GraphQLWorkbench } from "./components/workbench/GraphQLWorkbench";
import { HttpWorkbench } from "./components/workbench/HttpWorkbench";
import { SSEWorkbench } from "./components/workbench/SSEWorkbench";
import { WebSocketWorkbench } from "./components/workbench/WebSocketWorkbench";
import { useShortcuts } from "./hooks/useShortcuts";
import { listenEvent } from "./lib/tauri";
import { applyTheme } from "./lib/theme";
import { useWorkbenchStore } from "./store/useWorkbenchStore";
import { TAURI_EVENTS, type MockHitEvent } from "./types/velloz";

export function App() {
  const {
    theme,
    activeSidebarView,
    sidebarCollapsed,
    toggleSidebarCollapsed,
    tabs,
    activeTabId,
    openNewTab,
    requestCloseTab,
    saveTabToCollection,
    triggerSendActiveTab,
    hydrateSession,
    hydrateFromBackend,
    persistSession,
    setImportModalOpen,
    setCommandPaletteOpen,
    setEnvModalOpen,
  } = useWorkbenchStore();

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="true"], .cm-editor')) return;
      e.preventDefault();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F5" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "r")) {
        e.preventDefault();
      }
    };
    window.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    hydrateSession();
    void hydrateFromBackend();
    const unsub = useWorkbenchStore.subscribe(() => {
      persistSession();
    });
    return () => unsub();
  }, [hydrateSession, hydrateFromBackend, persistSession]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const autoReload = () => {
      const s = useWorkbenchStore.getState();
      void s.hydrateFromBackend();
      void s.refreshMockServers();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") autoReload();
    };
    window.addEventListener("focus", autoReload);
    document.addEventListener("visibilitychange", onVisibility);

    const unsubs: (() => void)[] = [];
    void listenEvent("shortcut:close-tab", () => {
      const id = useWorkbenchStore.getState().activeTabId;
      if (id) useWorkbenchStore.getState().requestCloseTab(id);
    }).then((fn) => unsubs.push(fn));
    void listenEvent("shortcut:new-tab", () => {
      useWorkbenchStore.getState().openNewTab("http");
    }).then((fn) => unsubs.push(fn));
    void listenEvent("shortcut:save", () => {
      const s = useWorkbenchStore.getState();
      if (s.envModalOpen || s.activeSidebarView === "environments") {
        s.triggerSaveEnv();
      } else if (s.activeSidebarView === "collections" && s.activeTabId) {
        s.saveTabToCollection(s.activeTabId);
      }
    }).then((fn) => unsubs.push(fn));
    void listenEvent<MockHitEvent>(TAURI_EVENTS.MOCK_HIT, (hit) => {
      useWorkbenchStore.getState().appendMockHit(hit);
    }).then((fn) => unsubs.push(fn));
    void listenEvent(TAURI_EVENTS.STORE_CHANGED, () => {
      const s = useWorkbenchStore.getState();
      void s.hydrateFromBackend();
      void s.refreshMockServers();
    }).then((fn) => unsubs.push(fn));
    return () => {
      window.removeEventListener("focus", autoReload);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const fn of unsubs) fn();
    };
  }, []);

  useShortcuts({
    onSend: () => {
      if (activeSidebarView === "collections" && activeTab?.kind === "http") {
        triggerSendActiveTab();
      }
    },
    onSave: () => {
      const s = useWorkbenchStore.getState();
      if (s.envModalOpen || s.activeSidebarView === "environments") {
        s.triggerSaveEnv();
      } else if (s.activeSidebarView === "collections" && activeTab) {
        saveTabToCollection(activeTab.id);
      }
    },
    onNewTab: () => {
      openNewTab("http");
    },
    onCloseTab: () => {
      if (activeTabId) {
        requestCloseTab(activeTabId);
      }
    },
    onImport: () => {
      setImportModalOpen(true);
    },
    onCommandPalette: () => {
      setCommandPaletteOpen(true);
    },
    onSwitchEnv: () => {
      setEnvModalOpen(true);
    },
    onToggleSidebar: () => {
      const view = useWorkbenchStore.getState().activeSidebarView;
      if (view === "collections" || view === "flows" || view === "runner") {
        toggleSidebarCollapsed();
      }
    },
  });

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-[var(--vz-canvas)] text-[var(--vz-text-primary)]">
      {/* Left 64px Navigation Icon Rail */}
      <IconRail />

      {/* Main Workspace Column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar />

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {activeSidebarView === "collections" && (
            <div className="flex min-h-0 flex-1 overflow-hidden p-1">
              {!sidebarCollapsed && (
                <>
                  <CollectionTree />
                  <SidebarResizer />
                </>
              )}

              <main className="flex min-w-0 flex-1 flex-col gap-1 overflow-hidden">
                <TabBar />
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  {!activeTab && (
                    <div className="vz-card flex h-full flex-col items-center justify-center gap-4 rounded-[20px] p-8 text-center">
                      <PingoMascot
                        variant="happy"
                        size={92}
                        className="rounded-3xl border border-[var(--vz-border-card)] shadow-[0_8px_24px_rgba(37,137,255,0.14)]"
                        label="Pingo waiting for a new request"
                      />
                      <div className="space-y-1">
                        <h2 className="text-base font-bold text-[var(--vz-text-primary)]">
                          Ready to explore your APIs
                        </h2>
                        <p className="max-w-sm text-xs text-[var(--vz-text-muted)]">
                          Open an endpoint from the Collections sidebar or spin up a fresh HTTP,
                          GraphQL, WebSocket, or SSE tab.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openNewTab("http")}
                        className="vz-btn-primary inline-flex h-10 items-center gap-2 rounded-xl px-5 text-xs"
                      >
                        <Plus className="h-4 w-4" strokeWidth={2} />
                        New HTTP Request
                      </button>
                    </div>
                  )}
                  {activeTab?.kind === "http" && <HttpWorkbench tab={activeTab} />}
                  {activeTab?.kind === "graphql" && <GraphQLWorkbench tab={activeTab} />}
                  {activeTab?.kind === "websocket" && <WebSocketWorkbench tab={activeTab} />}
                  {activeTab?.kind === "sse" && <SSEWorkbench tab={activeTab} />}
                  {activeTab?.kind === "runner" && <RunnerView />}
                  {activeTab?.kind === "mcp" && <McpView />}
                </div>
              </main>
            </div>
          )}

          {activeSidebarView === "flows" && <FlowsView />}
          {activeSidebarView === "environments" && <EnvironmentsView />}
          {activeSidebarView === "mocks" && <MocksView />}
          {activeSidebarView === "history" && <HistoryView />}
          {activeSidebarView === "runner" && <RunnerView />}
          {activeSidebarView === "mcp" && <McpView />}
        </div>

        <ConsoleDrawer />
      </div>

      {/* Global Overlays & Drawers */}
      <CommandPaletteModal />
      <VariablesInspectorModal />
      <EnvSwitcherModal />
      <GitSyncModal />
      <ImportModal />
      <CodeGenModal />
      <CookiesModal />
      <SettingsModal />
      <ConfirmDialog />
      <ToastContainer />
    </div>
  );
}

export default App;
