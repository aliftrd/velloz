import type { ThemeMode } from "../lib/theme";
import type {
  Collection,
  ConsoleLogEntry,
  CookieItem,
  EnvVariable,
  Environment,
  FlowDocument,
  Folder,
  GoogleAuthUser,
  HistoryEntry,
  HttpMethod,
  HttpResponse,
  MockHitEvent,
  MockServerConfig,
  MockServerStatus,
  RequestItem,
  ResponseLayout,
  SidebarView,
  TabKind,
  TeamPresenceEntry,
  TeamSyncStatus,
  VarSuggestion,
  WorkbenchTab,
  Workspace,
} from "../types/velloz";

export interface ConfirmDialogConfig {
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}

export interface ToastItem {
  id: string;
  message: string;
  variant?: "success" | "info" | "error";
}

export interface WorkspaceDefaults {
  timeoutMs: number;
  verifySsl: boolean;
  followRedirects: boolean;
  proxyUrl: string;
}

export interface WorkbenchState {
  theme: ThemeMode;
  alwaysOnTop: boolean;
  responseLayout: ResponseLayout;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  defaults: WorkspaceDefaults;

  workspaces: Workspace[];
  activeWorkspaceId: string;
  collections: Collection[];
  flows: FlowDocument[];
  activeFlowId: string | null;
  environments: Environment[];
  globals: EnvVariable[];
  activeEnvironmentId: string | null;
  history: HistoryEntry[];
  cookies: CookieItem[];
  mockServers: MockServerStatus[];
  selectedMockId: string;
  mockHits: MockHitEvent[];
  mockHitsPaused: boolean;
  teamStatus: TeamSyncStatus | null;
  teamPresence: TeamPresenceEntry[];
  authChecked: boolean;
  authUser: GoogleAuthUser | null;

  activeSidebarView: SidebarView;
  expandedCols: string[];
  expandedFolders: string[];
  tabs: WorkbenchTab[];
  activeTabId: string | null;
  responsesByTab: Record<string, HttpResponse | null>;

  consoleOpen: boolean;
  consoleLogs: ConsoleLogEntry[];
  commandPaletteOpen: boolean;
  varsInspectorOpen: boolean;
  envModalOpen: boolean;
  cookiesModalOpen: boolean;
  importModalOpen: boolean;
  codeGenModalOpen: boolean;
  teamModalOpen: boolean;
  settingsModalOpen: boolean;
  confirmDialog: ConfirmDialogConfig | null;
  toasts: ToastItem[];
  sendTriggerCount: number;
  saveEnvTriggerCount: number;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  toggleAlwaysOnTop: () => void;
  setResponseLayout: (layout: ResponseLayout) => void;
  setSidebarWidth: (width: number) => void;
  toggleSidebarCollapsed: () => void;
  hydrateSession: () => void;
  hydrateFromBackend: () => Promise<void>;
  persistSession: () => void;
  updateDefaults: (patch: Partial<WorkspaceDefaults>) => void;
  resetDefaults: () => void;

  setActiveWorkspace: (workspaceId: string) => void;
  addWorkspace: (name: string) => void;
  renameWorkspace: (workspaceId: string, name: string) => void;
  deleteWorkspace: (workspaceId: string) => void;

  addCollection: (col: Collection) => void;
  createCollection: (name: string) => Collection;
  renameCollection: (colId: string, name: string) => void;
  reorderCollection: (
    sourceColId: string,
    targetColId: string,
    position: "before" | "after",
  ) => void;
  duplicateCollection: (colId: string) => Collection | null;
  deleteCollection: (colId: string) => void;
  createFolder: (colId: string, name: string, parentFolderId?: string | null) => void;
  renameFolder: (colId: string, folderId: string, name: string) => void;
  deleteFolder: (colId: string, folderId: string) => void;
  duplicateFolder: (colId: string, folderId: string) => Folder | null;
  reorderFolder: (
    colId: string,
    sourceFolderId: string,
    targetFolderId: string | null,
    position: "before" | "after" | "inside",
  ) => void;
  moveFolderStep: (colId: string, folderId: string, direction: "up" | "down") => void;
  createRequestInCollection: (
    colId: string,
    folderId?: string | null,
    protocol?: "http" | "graphql" | "websocket" | "sse",
    name?: string,
  ) => RequestItem;
  addRequestToCollection: (colId: string, req: RequestItem, folderId?: string | null) => void;
  renameRequest: (colId: string, reqId: string, name: string) => void;
  duplicateRequest: (colId: string, reqId: string) => RequestItem | null;
  deleteRequestFromCollection: (colId: string, reqId: string) => void;
  reorderRequest: (
    colId: string,
    sourceReqId: string,
    targetReqId: string,
    position: "before" | "after",
  ) => void;
  moveRequestToFolder: (colId: string, reqId: string, targetFolderId: string | null) => void;
  moveRequestBetweenCollections: (
    sourceColId: string,
    reqId: string,
    targetColId: string,
    targetFolderId: string | null,
    targetReqId?: string | null,
    position?: "before" | "after",
  ) => void;
  moveFolderBetweenCollections: (
    sourceColId: string,
    folderId: string,
    targetColId: string,
    targetFolderId: string | null,
    position?: "before" | "after" | "inside",
  ) => void;
  ensureStandaloneCollection: () => Collection;
  moveRequestToStandalone: (sourceColId: string, reqId: string) => void;
  moveFolderToStandalone: (sourceColId: string, folderId: string) => void;
  moveRequestStep: (colId: string, reqId: string, direction: "up" | "down") => void;
  saveTabToCollection: (tabId: string) => boolean;
  renameTab: (tabId: string, title: string) => void;

  addEnvironment: (env: Environment) => void;
  updateEnvironment: (env: Environment) => void;
  renameEnvironment: (envId: string, name: string) => void;
  duplicateEnvironment: (envId: string) => Environment | null;
  deleteEnvironment: (envId: string) => void;
  updateGlobals: (vars: EnvVariable[]) => void;

  addHistoryEntry: (entry: HistoryEntry) => void;
  deleteHistoryEntry: (entryId: string) => void;
  clearHistoryList: () => void;
  setCookies: (cookies: CookieItem[]) => void;
  setMockServers: (servers: MockServerStatus[]) => void;
  setSelectedMockId: (mockId: string) => void;
  upsertMockServer: (server: MockServerStatus) => void;
  updateMockServerConfig: (mockId: string, patch: Partial<MockServerConfig>) => void;
  refreshMockServers: () => Promise<void>;
  appendMockHit: (hit: MockHitEvent) => void;
  setMockHitsPaused: (paused: boolean) => void;
  clearMockHits: () => void;

  setActiveFlow: (flowId: string | null) => void;
  createFlow: (name?: string) => FlowDocument;
  renameFlow: (flowId: string, name: string) => void;
  duplicateFlow: (flowId: string) => FlowDocument | null;
  deleteFlow: (flowId: string) => void;
  updateFlow: (flowId: string, updater: (flow: FlowDocument) => FlowDocument) => void;

  setActiveSidebarView: (view: SidebarView) => void;
  toggleExpandedCol: (colId: string) => void;
  toggleExpandedFolder: (folderId: string) => void;
  collapseAllTree: () => void;

  openNewTab: (
    kind?: TabKind,
    title?: string,
    req?: RequestItem,
    collectionId?: string | null,
    folderId?: string | null,
  ) => WorkbenchTab;
  openOrFocusRequestTab: (
    req: RequestItem,
    collectionId?: string | null,
    folderId?: string | null,
  ) => WorkbenchTab;
  setActiveTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  closeAllTabs: () => void;
  requestCloseTab: (tabId: string) => void;
  requestCloseOtherTabs: (tabId: string) => void;
  requestCloseAllTabs: () => void;
  duplicateTab: (tabId: string) => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;
  updateTabUrl: (tabId: string, url: string) => void;
  updateTabMethod: (tabId: string, method: HttpMethod) => void;
  updateTabRequest: (tabId: string, patch: Partial<RequestItem>) => void;
  setTabConnected: (tabId: string, connected: boolean) => void;
  setTabResponse: (tabId: string, response: HttpResponse | null) => void;
  triggerSendActiveTab: () => void;
  triggerSaveEnv: () => void;

  setActiveEnvironment: (envId: string | null) => void;
  applyScriptVariableUpdates: (
    envUpdates?: Record<string, string | null>,
    globalUpdates?: Record<string, string | null>,
  ) => void;
  collectActiveVariables: () => VarSuggestion[];
  getActiveEnvMap: () => Record<string, string>;

  toggleConsole: () => void;
  addConsoleLog: (level: ConsoleLogEntry["level"], message: string) => void;
  clearConsoleLogs: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setVarsInspectorOpen: (open: boolean) => void;
  setEnvModalOpen: (open: boolean) => void;
  setCookiesModalOpen: (open: boolean) => void;
  setImportModalOpen: (open: boolean) => void;
  setCodeGenModalOpen: (open: boolean) => void;
  setTeamModalOpen: (open: boolean) => void;
  setTeamStatus: (status: TeamSyncStatus | null) => void;
  setTeamPresence: (presence: TeamPresenceEntry[]) => void;
  setAuthChecked: (checked: boolean) => void;
  setAuthUser: (user: GoogleAuthUser | null) => void;
  setSettingsModalOpen: (open: boolean) => void;
  requestConfirm: (config: ConfirmDialogConfig) => void;
  closeConfirm: () => void;
  showToast: (message: string, variant?: ToastItem["variant"]) => void;
  dismissToast: (id: string) => void;
}
