import { useEffect, useState } from "react";
import { LogIn, Plus } from "lucide-react";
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
  ImportModal,
  SettingsModal,
  TeamSyncModal,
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
import {
  googleAuthGetState,
  googleAuthLogin,
  listenEvent,
  teamGetStatus,
  teamSyncNow,
} from "./lib/tauri";
import { applyTheme } from "./lib/theme";
import { useWorkbenchStore } from "./store/useWorkbenchStore";
import {
  TAURI_EVENTS,
  type MockHitEvent,
  type SyncEventPayload,
  type TeamPresenceEntry,
} from "./types/velloz";

export function App() {
  const {
    theme,
    activeSidebarView,
    sidebarCollapsed,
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
    authChecked,
    authUser,
    setAuthChecked,
    setAuthUser,
  } = useWorkbenchStore();

  const [oauthConfigured, setOauthConfigured] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  useEffect(() => {
    if (useWorkbenchStore.getState().authChecked) return;
    let active = true;
    void googleAuthGetState()
      .then((res) => {
        if (!active) return;
        setOauthConfigured(res.configured);
        useWorkbenchStore.getState().setAuthUser(res.user);
        useWorkbenchStore.getState().setAuthChecked(true);
      })
      .catch((err) => {
        if (!active) return;
        setAuthError(err instanceof Error ? err.message : String(err));
        useWorkbenchStore.getState().setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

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
    if (!authUser) return;
    const autoReload = () => {
      const s = useWorkbenchStore.getState();
      void s.hydrateFromBackend();
      void s.refreshMockServers();
      if (s.teamStatus?.serverUrl) {
        void teamSyncNow(s.activeWorkspaceId).catch(() => {});
      }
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
    void listenEvent<SyncEventPayload>(TAURI_EVENTS.SYNC_EVENT, (ev) => {
      const s = useWorkbenchStore.getState();
      if (ev.workspaceId !== s.activeWorkspaceId) return;
      s.setTeamStatus({
        status: ev.status,
        serverUrl: s.teamStatus?.serverUrl ?? "",
        remoteWorkspaceId: s.teamStatus?.remoteWorkspaceId,
        remoteWorkspaceName: s.teamStatus?.remoteWorkspaceName,
        memberId: s.teamStatus?.memberId,
        memberName: s.teamStatus?.memberName,
        role: s.teamStatus?.role,
        lastSeq: s.teamStatus?.lastSeq ?? 0,
        outboxCount: ev.outboxCount,
        conflicts: ev.conflicts ?? [],
        presence: s.teamPresence,
      });
      if (ev.pulled > 0) {
        void s.hydrateFromBackend();
      }
      void teamGetStatus(ev.workspaceId).then((full) => {
        useWorkbenchStore.getState().setTeamStatus(full);
      });
    }).then((fn) => unsubs.push(fn));
    void listenEvent<TeamPresenceEntry[]>(TAURI_EVENTS.TEAM_PRESENCE, (list) => {
      useWorkbenchStore.getState().setTeamPresence(Array.isArray(list) ? list : []);
    }).then((fn) => unsubs.push(fn));
    void teamGetStatus(useWorkbenchStore.getState().activeWorkspaceId)
      .then((full) => {
        useWorkbenchStore.getState().setTeamStatus(full);
        useWorkbenchStore.getState().setTeamPresence(full.presence ?? []);
      })
      .catch(() => {});
    return () => {
      window.removeEventListener("focus", autoReload);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const fn of unsubs) fn();
    };
  }, [authUser]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      const user = await googleAuthLogin();
      setAuthUser(user);
      setAuthChecked(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    } finally {
      setSigningIn(false);
    }
  };

  useShortcuts({
    onSend: () => {
      if (authUser && activeSidebarView === "collections" && activeTab?.kind === "http") {
        triggerSendActiveTab();
      }
    },
    onSave: () => {
      if (!authUser) return;
      const s = useWorkbenchStore.getState();
      if (s.envModalOpen || s.activeSidebarView === "environments") {
        s.triggerSaveEnv();
      } else if (s.activeSidebarView === "collections" && activeTab) {
        saveTabToCollection(activeTab.id);
      }
    },
    onNewTab: () => {
      if (authUser) openNewTab("http");
    },
    onCloseTab: () => {
      if (authUser && activeTabId) {
        requestCloseTab(activeTabId);
      }
    },
    onImport: () => {
      if (authUser) setImportModalOpen(true);
    },
    onCommandPalette: () => {
      if (authUser) setCommandPaletteOpen(true);
    },
    onSwitchEnv: () => {
      if (authUser) setEnvModalOpen(true);
    },
  });

  if (!authChecked) {
    return (
      <div className="flex h-dvh w-screen items-center justify-center bg-[var(--vz-canvas)] text-xs font-semibold text-[var(--vz-text-muted)]">
        Checking Google session...
      </div>
    );
  }

  if (!authUser) {
    return (
      <main
        aria-label="Google Sign-In"
        className="flex h-dvh w-screen items-center justify-center bg-[var(--vz-canvas)] p-6 text-[var(--vz-text-primary)]"
      >
        <div className="vz-modal flex w-full max-w-md flex-col items-center gap-5 rounded-[24px] p-8 text-center">
          <PingoMascot
            variant="happy"
            size={84}
            className="rounded-3xl border border-[var(--vz-border-card)] shadow-[0_8px_24px_rgba(37,137,255,0.14)]"
            label="Velloz sign-in mascot"
          />
          <div className="space-y-1">
            <h1 className="text-lg font-bold text-[var(--vz-text-primary)]">Sign in to Velloz</h1>
            <p className="text-xs text-[var(--vz-text-muted)]">
              Sign in with your Google account to open your API workspace. Session tokens are stored
              in your OS keychain.
            </p>
          </div>

          {authError && (
            <div
              role="alert"
              className="w-full rounded-xl px-3.5 py-2.5 text-left text-xs font-medium"
              style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
            >
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn || !oauthConfigured}
            onClick={() => void handleGoogleSignIn()}
            className="vz-btn-primary inline-flex h-10 w-full items-center justify-center gap-2 rounded-full px-5 text-xs font-semibold disabled:opacity-60"
          >
            <LogIn className="h-4 w-4" strokeWidth={2} />
            {signingIn ? "Waiting for Google in browser..." : "Continue with Google"}
          </button>

          {!oauthConfigured && (
            <p className="text-[11px] text-[var(--vz-text-muted)]">
              This build was compiled without Google OAuth credentials.
            </p>
          )}
        </div>
      </main>
    );
  }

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
                        className="vz-btn-primary inline-flex h-10 items-center gap-2 rounded-full px-5 text-xs"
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
      <ImportModal />
      <CodeGenModal />
      <CookiesModal />
      <TeamSyncModal />
      <SettingsModal />
      <ConfirmDialog />
      <ToastContainer />
    </div>
  );
}

export default App;
