import { ConsoleDrawer } from "./components/layout/ConsoleDrawer";
import { TabBar } from "./components/layout/TabBar";
import { TopBar } from "./components/layout/TopBar";
import {
  CodeGenModal,
  CookiesModal,
  EnvSwitcherModal,
  ImportModal,
  PostbotDrawer,
  SettingsModal,
  TeamSyncModal,
} from "./components/modals";
import { Sidebar } from "./components/sidebar/Sidebar";
import { GraphQLWorkbench } from "./components/workbench/GraphQLWorkbench";
import { HttpWorkbench } from "./components/workbench/HttpWorkbench";
import { McpWorkbench } from "./components/workbench/McpWorkbench";
import { RunnerWorkbench } from "./components/workbench/RunnerWorkbench";
import { SSEWorkbench } from "./components/workbench/SSEWorkbench";
import { WebSocketWorkbench } from "./components/workbench/WebSocketWorkbench";
import { useShortcuts } from "./hooks/useShortcuts";
import { useWorkbenchStore } from "./store/useWorkbenchStore";

export function App() {
  const { tabs, activeTabId, openNewTab, setImportModalOpen } = useWorkbenchStore();
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? null;

  useShortcuts({
    onNewTab: () => openNewTab("http"),
    onImport: () => setImportModalOpen(true),
  });

  return (
    <div className="flex h-full flex-col gap-2 p-2">
      <TopBar />

      <div className="flex min-h-0 flex-1 gap-2">
        <Sidebar />

        <main className="vz-panel flex min-w-0 flex-1 flex-col overflow-hidden">
          <TabBar />
          <div className="min-h-0 flex-1 overflow-hidden">
            {!activeTab && (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[var(--vz-muted)]">
                <p className="font-bold">No open tabs</p>
                <button
                  type="button"
                  onClick={() => openNewTab("http")}
                  className="vz-btn rounded-md bg-[#FDE047] px-3 py-1.5 font-black text-[#111111]"
                >
                  + New HTTP Request
                </button>
              </div>
            )}
            {activeTab?.kind === "http" && <HttpWorkbench tab={activeTab} />}
            {activeTab?.kind === "graphql" && <GraphQLWorkbench />}
            {activeTab?.kind === "websocket" && <WebSocketWorkbench />}
            {activeTab?.kind === "sse" && <SSEWorkbench />}
            {activeTab?.kind === "runner" && <RunnerWorkbench />}
            {activeTab?.kind === "mcp" && <McpWorkbench />}
            {activeTab &&
              !["http", "graphql", "websocket", "sse", "runner", "mcp"].includes(
                activeTab.kind,
              ) && (
                <div className="p-4 text-xs font-semibold">
                  {activeTab.title} ({activeTab.kind})
                </div>
              )}
          </div>
        </main>
      </div>

      <ConsoleDrawer />
      <EnvSwitcherModal />
      <CookiesModal />
      <ImportModal />
      <CodeGenModal />
      <TeamSyncModal />
      <SettingsModal />
      <PostbotDrawer />
    </div>
  );
}

export default App;
