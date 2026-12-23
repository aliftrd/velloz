import { create } from "zustand";
import { applyTheme, type ThemeMode } from "../lib/theme";
import {
  clearHistory as tauriClearHistory,
  createWorkspace as tauriCreateWorkspace,
  deleteCollection as tauriDeleteCollection,
  deleteEnvironment as tauriDeleteEnvironment,
  deleteHistoryEntry as tauriDeleteHistoryEntry,
  deleteWorkspace as tauriDeleteWorkspace,
  isTauriRuntime,
  listCollections as tauriListCollections,
  listCookies as tauriListCookies,
  listEnvironments as tauriListEnvironments,
  listHistory as tauriListHistory,
  listWorkspaces as tauriListWorkspaces,
  loadGlobals as tauriLoadGlobals,
  saveCollection,
  saveEnvironment,
  saveGlobals as tauriSaveGlobals,
  setAlwaysOnTop,
} from "../lib/tauri";
import {
  DYNAMIC_VAR_SUGGESTIONS,
  type Collection,
  type ConsoleLogEntry,
  type CookieItem,
  type EnvVariable,
  type Environment,
  type Folder,
  type HistoryEntry,
  type HttpMethod,
  type HttpResponse,
  type RequestItem,
  type ResponseLayout,
  type SidebarView,
  type TabKind,
  type VarSuggestion,
  type WorkbenchTab,
  type Workspace,
} from "../types/velloz";

interface ConfirmDialogConfig {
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

interface WorkspaceDefaults {
  timeoutMs: number;
  verifySsl: boolean;
  followRedirects: boolean;
  proxyUrl: string;
}

interface WorkbenchState {
  theme: ThemeMode;
  alwaysOnTop: boolean;
  responseLayout: ResponseLayout;
  sidebarWidth: number;
  sidebarCollapsed: boolean;
  defaults: WorkspaceDefaults;

  workspaces: Workspace[];
  activeWorkspaceId: string;
  collections: Collection[];
  environments: Environment[];
  globals: EnvVariable[];
  activeEnvironmentId: string | null;
  history: HistoryEntry[];
  cookies: CookieItem[];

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
  postbotOpen: boolean;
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
  openOrFocusRequestTab: (req: RequestItem, collectionId?: string | null, folderId?: string | null) => WorkbenchTab;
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
  setPostbotOpen: (open: boolean) => void;
  setImportModalOpen: (open: boolean) => void;
  setCodeGenModalOpen: (open: boolean) => void;
  setTeamModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
  requestConfirm: (config: ConfirmDialogConfig) => void;
  closeConfirm: () => void;
  showToast: (message: string, variant?: ToastItem["variant"]) => void;
  dismissToast: (id: string) => void;
}

const DEFAULT_SETTINGS: WorkspaceDefaults = {
  timeoutMs: 30_000,
  verifySsl: true,
  followRedirects: true,
  proxyUrl: "",
};

const SESSION_STORAGE_KEY = "velloz.workbench.session.v2";

function upsertRequestInFolders(folders: Folder[], req: RequestItem, folderId?: string | null): [Folder[], boolean] {
  let updated = false;
  const next = folders.map((f) => {
    if (folderId && f.id === folderId) {
      updated = true;
      const exists = f.requests.some((r) => r.id === req.id);
      return {
        ...f,
        requests: exists ? f.requests.map((r) => (r.id === req.id ? req : r)) : [...f.requests, req],
      };
    }
    if (!folderId && f.requests.some((r) => r.id === req.id)) {
      updated = true;
      return {
        ...f,
        requests: f.requests.map((r) => (r.id === req.id ? req : r)),
      };
    }
    const [subFolders, subUpdated] = upsertRequestInFolders(f.folders, req, folderId);
    if (subUpdated) {
      updated = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, updated];
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function cloneRequestItem(req: RequestItem, appendCopy: boolean): RequestItem {
  return {
    ...req,
    id: uid("req"),
    name: appendCopy ? `${req.name} (Copy)` : req.name,
    params: req.params.map((p) => ({ ...p, id: uid("p") })),
    headers: req.headers.map((h) => ({ ...h, id: uid("h") })),
    auth: req.auth ? { ...req.auth } : undefined,
    body:
      req.body.mode === "urlencoded" || req.body.mode === "formdata"
        ? { ...req.body, entries: req.body.entries.map((e) => ({ ...e, id: uid("b") })) }
        : { ...req.body },
    settings: req.settings ? { ...req.settings } : undefined,
    examples: req.examples?.map((ex) => ({
      ...ex,
      id: uid("ex"),
      headers: ex.headers.map((h) => ({ ...h, id: uid("eh") })),
    })),
  };
}

function cloneFolderTree(folder: Folder, appendCopy: boolean): Folder {
  return {
    ...folder,
    id: uid("fld"),
    name: appendCopy ? `${folder.name} (Copy)` : folder.name,
    folders: folder.folders.map((sub) => cloneFolderTree(sub, false)),
    requests: folder.requests.map((r) => cloneRequestItem(r, false)),
  };
}

function folderContainsId(folder: Folder, targetId: string): boolean {
  if (folder.id === targetId) return true;
  return folder.folders.some((sub) => folderContainsId(sub, targetId));
}

function insertSubfolderInFolders(
  folders: Folder[],
  parentFolderId: string,
  newFolder: Folder,
): Folder[] {
  return folders.map((f) => {
    if (f.id === parentFolderId) {
      return { ...f, folders: [...f.folders, newFolder] };
    }
    return { ...f, folders: insertSubfolderInFolders(f.folders, parentFolderId, newFolder) };
  });
}

function removeFolderFromTree(folders: Folder[], folderId: string): Folder[] {
  return folders
    .filter((f) => f.id !== folderId)
    .map((f) => ({ ...f, folders: removeFolderFromTree(f.folders, folderId) }));
}

function duplicateFolderInTree(folders: Folder[], folderId: string): [Folder[], Folder | null] {
  let cloned: Folder | null = null;
  const result: Folder[] = [];
  for (const f of folders) {
    if (f.id === folderId) {
      cloned = cloneFolderTree(f, true);
      result.push(f, cloned);
    } else {
      const [subFolders, subCloned] = duplicateFolderInTree(f.folders, folderId);
      if (subCloned) {
        cloned = subCloned;
        result.push({ ...f, folders: subFolders });
      } else {
        result.push(f);
      }
    }
  }
  return [result, cloned];
}

function duplicateRequestInFolders(
  folders: Folder[],
  reqId: string,
): [Folder[], RequestItem | null] {
  let cloned: RequestItem | null = null;
  const next = folders.map((f) => {
    const idx = f.requests.findIndex((r) => r.id === reqId);
    if (idx >= 0) {
      cloned = cloneRequestItem(f.requests[idx], true);
      const nextReqs = [...f.requests];
      nextReqs.splice(idx + 1, 0, cloned);
      return { ...f, requests: nextReqs };
    }
    const [subFolders, subCloned] = duplicateRequestInFolders(f.folders, reqId);
    if (subCloned) {
      cloned = subCloned;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, cloned];
}

function extractFolderFromTree(folders: Folder[], folderId: string): [Folder[], Folder | null] {
  let extracted: Folder | null = null;
  const next: Folder[] = [];
  for (const f of folders) {
    if (f.id === folderId) {
      extracted = f;
      continue;
    }
    const [subFolders, subExtracted] = extractFolderFromTree(f.folders, folderId);
    if (subExtracted) {
      extracted = subExtracted;
      next.push({ ...f, folders: subFolders });
    } else {
      next.push(f);
    }
  }
  return [next, extracted];
}

function insertFolderRelative(
  folders: Folder[],
  folderToInsert: Folder,
  targetFolderId: string,
  position: "before" | "after" | "inside",
): [Folder[], boolean] {
  let inserted = false;
  const next: Folder[] = [];
  for (const f of folders) {
    if (f.id === targetFolderId) {
      inserted = true;
      if (position === "before") {
        next.push(folderToInsert, f);
      } else if (position === "after") {
        next.push(f, folderToInsert);
      } else {
        next.push({ ...f, folders: [...f.folders, folderToInsert] });
      }
      continue;
    }
    const [subFolders, subInserted] = insertFolderRelative(
      f.folders,
      folderToInsert,
      targetFolderId,
      position,
    );
    if (subInserted) {
      inserted = true;
      next.push({ ...f, folders: subFolders });
    } else {
      next.push(f);
    }
  }
  return [next, inserted];
}

function extractRequestFromFolders(
  folders: Folder[],
  reqId: string,
): [Folder[], RequestItem | null] {
  let extracted: RequestItem | null = null;
  const next = folders.map((f) => {
    const idx = f.requests.findIndex((r) => r.id === reqId);
    if (idx >= 0) {
      extracted = f.requests[idx];
      return { ...f, requests: f.requests.filter((r) => r.id !== reqId) };
    }
    const [subFolders, subExtracted] = extractRequestFromFolders(f.folders, reqId);
    if (subExtracted) {
      extracted = subExtracted;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, extracted];
}

function insertRequestRelativeInFolders(
  folders: Folder[],
  reqToInsert: RequestItem,
  targetReqId: string,
  position: "before" | "after",
): [Folder[], boolean] {
  let inserted = false;
  const next = folders.map((f) => {
    const idx = f.requests.findIndex((r) => r.id === targetReqId);
    if (idx >= 0) {
      inserted = true;
      const nextReqs = [...f.requests];
      nextReqs.splice(position === "before" ? idx : idx + 1, 0, reqToInsert);
      return { ...f, requests: nextReqs };
    }
    const [subFolders, subInserted] = insertRequestRelativeInFolders(
      f.folders,
      reqToInsert,
      targetReqId,
      position,
    );
    if (subInserted) {
      inserted = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, inserted];
}

function appendRequestToFolder(
  folders: Folder[],
  reqToInsert: RequestItem,
  targetFolderId: string,
): [Folder[], boolean] {
  let inserted = false;
  const next = folders.map((f) => {
    if (f.id === targetFolderId) {
      inserted = true;
      return { ...f, requests: [...f.requests, reqToInsert] };
    }
    const [subFolders, subInserted] = appendRequestToFolder(
      f.folders,
      reqToInsert,
      targetFolderId,
    );
    if (subInserted) {
      inserted = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, inserted];
}

function moveFolderStepInTree(
  folders: Folder[],
  folderId: string,
  direction: "up" | "down",
): [Folder[], boolean] {
  const idx = folders.findIndex((f) => f.id === folderId);
  if (idx >= 0) {
    const targetIdx = direction === "up" ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= folders.length) return [folders, false];
    const next = [...folders];
    const [item] = next.splice(idx, 1);
    next.splice(targetIdx, 0, item);
    return [next, true];
  }
  let moved = false;
  const next = folders.map((f) => {
    const [subFolders, subMoved] = moveFolderStepInTree(f.folders, folderId, direction);
    if (subMoved) {
      moved = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, moved];
}

function moveRequestStepInFolders(
  folders: Folder[],
  reqId: string,
  direction: "up" | "down",
): [Folder[], boolean] {
  let moved = false;
  const next = folders.map((f) => {
    const idx = f.requests.findIndex((r) => r.id === reqId);
    if (idx >= 0) {
      const targetIdx = direction === "up" ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= f.requests.length) return f;
      moved = true;
      const nextReqs = [...f.requests];
      const [item] = nextReqs.splice(idx, 1);
      nextReqs.splice(targetIdx, 0, item);
      return { ...f, requests: nextReqs };
    }
    const [subFolders, subMoved] = moveRequestStepInFolders(f.folders, reqId, direction);
    if (subMoved) {
      moved = true;
      return { ...f, folders: subFolders };
    }
    return f;
  });
  return [next, moved];
}

function renameFolderInTree(folders: Folder[], folderId: string, name: string): Folder[] {
  return folders.map((f) => ({
    ...f,
    name: f.id === folderId ? name : f.name,
    folders: renameFolderInTree(f.folders, folderId, name),
  }));
}

function renameRequestInFolders(folders: Folder[], reqId: string, name: string): Folder[] {
  return folders.map((f) => ({
    ...f,
    requests: f.requests.map((r) => (r.id === reqId ? { ...r, name } : r)),
    folders: renameRequestInFolders(f.folders, reqId, name),
  }));
}

function removeRequestFromFolders(folders: Folder[], reqId: string): Folder[] {
  return folders.map((f) => ({
    ...f,
    requests: f.requests.filter((r) => r.id !== reqId),
    folders: removeRequestFromFolders(f.folders, reqId),
  }));
}

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  theme: "light",
  alwaysOnTop: false,
  responseLayout: "bottom",
  sidebarWidth: 260,
  sidebarCollapsed: false,
  defaults: { ...DEFAULT_SETTINGS },

  workspaces: [
    {
      id: "ws-default",
      name: "Default Workspace",
      mode: "personal",
      revision: 1,
    },
  ],
  activeWorkspaceId: "ws-default",
  collections: [],
  environments: [],
  globals: [],
  activeEnvironmentId: null,
  history: [],
  cookies: [],
  activeSidebarView: "collections",
  expandedCols: [],
  expandedFolders: [],
  tabs: [],
  activeTabId: null,
  responsesByTab: {},

  consoleOpen: false,
  consoleLogs: [],
  commandPaletteOpen: false,
  varsInspectorOpen: false,
  envModalOpen: false,
  cookiesModalOpen: false,
  postbotOpen: false,
  importModalOpen: false,
  codeGenModalOpen: false,
  teamModalOpen: false,
  settingsModalOpen: false,
  confirmDialog: null,
  toasts: [],
  sendTriggerCount: 0,
  saveEnvTriggerCount: 0,

  setTheme: (theme) => {
    applyTheme(theme);
    set({ theme });
  },

  toggleTheme: () => {
    const next: ThemeMode = get().theme === "light" ? "dark" : "light";
    applyTheme(next);
    set({ theme: next });
  },

  toggleAlwaysOnTop: () => {
    const next = !get().alwaysOnTop;
    void setAlwaysOnTop(next);
    set({ alwaysOnTop: next });
  },

  setResponseLayout: (responseLayout) => set({ responseLayout }),
  setSidebarWidth: (width) => set({ sidebarWidth: Math.min(420, Math.max(240, Math.round(width))) }),
  toggleSidebarCollapsed: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),

  hydrateSession: () => {
    try {
      if (typeof window === "undefined" || !window.localStorage) return;
      const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<{
        theme: ThemeMode;
        responseLayout: ResponseLayout;
        sidebarWidth: number;
        sidebarCollapsed: boolean;
        defaults: WorkspaceDefaults;
        workspaces: Workspace[];
        activeWorkspaceId: string;
        collections: Collection[];
        environments: Environment[];
        globals: EnvVariable[];
        activeEnvironmentId: string | null;
        history: HistoryEntry[];
        cookies: CookieItem[];
        activeSidebarView: SidebarView;
        expandedCols: string[];
        expandedFolders: string[];
        tabs: WorkbenchTab[];
        activeTabId: string | null;
      }>;
      set((s) => ({
        theme: saved.theme === "dark" || saved.theme === "light" ? saved.theme : s.theme,
        responseLayout:
          saved.responseLayout === "right" || saved.responseLayout === "bottom"
            ? saved.responseLayout
            : s.responseLayout,
        sidebarWidth:
          typeof saved.sidebarWidth === "number"
            ? Math.min(420, Math.max(240, saved.sidebarWidth))
            : s.sidebarWidth,
        sidebarCollapsed:
          typeof saved.sidebarCollapsed === "boolean"
            ? saved.sidebarCollapsed
            : s.sidebarCollapsed,
        defaults: saved.defaults ? { ...s.defaults, ...saved.defaults } : s.defaults,
        workspaces:
          Array.isArray(saved.workspaces) && saved.workspaces.length > 0
            ? saved.workspaces
            : s.workspaces,
        activeWorkspaceId: saved.activeWorkspaceId ?? s.activeWorkspaceId,
        collections: Array.isArray(saved.collections) ? saved.collections : s.collections,
        environments: Array.isArray(saved.environments) ? saved.environments : s.environments,
        globals: Array.isArray(saved.globals) ? saved.globals : s.globals,
        activeEnvironmentId:
          saved.activeEnvironmentId !== undefined ? saved.activeEnvironmentId : s.activeEnvironmentId,
        history: Array.isArray(saved.history) ? saved.history : s.history,
        cookies: Array.isArray(saved.cookies) ? saved.cookies : s.cookies,
        activeSidebarView: saved.activeSidebarView ?? s.activeSidebarView,
        expandedCols: Array.isArray(saved.expandedCols) ? saved.expandedCols : s.expandedCols,
        expandedFolders: Array.isArray(saved.expandedFolders)
          ? saved.expandedFolders
          : s.expandedFolders,
        tabs: Array.isArray(saved.tabs) ? saved.tabs : s.tabs,
        activeTabId: saved.activeTabId !== undefined ? saved.activeTabId : s.activeTabId,
      }));
    } catch {
      // ignore corrupted session storage
    }
  },

  hydrateFromBackend: async () => {
    if (!isTauriRuntime()) return;
    try {
      const workspaces = await tauriListWorkspaces();
      if (!workspaces.length) return;
      const cur = get();
      const wsId = workspaces.some((w) => w.id === cur.activeWorkspaceId)
        ? cur.activeWorkspaceId
        : workspaces[0].id;

      let [collections, environments, globals, history, cookies] = await Promise.all([
        tauriListCollections(wsId),
        tauriListEnvironments(wsId),
        tauriLoadGlobals(wsId),
        tauriListHistory(wsId),
        tauriListCookies(),
      ]);

      // One-time migration if data was previously written under "ws-default"
      if (wsId !== "ws-default" && collections.length === 0 && environments.length === 0) {
        const [legacyCols, legacyEnvs] = await Promise.all([
          tauriListCollections("ws-default"),
          tauriListEnvironments("ws-default"),
        ]);
        if (legacyCols.length > 0) {
          collections = await Promise.all(
            legacyCols.map((c) => saveCollection({ ...c, workspaceId: wsId })),
          );
        }
        if (legacyEnvs.length > 0) {
          environments = await Promise.all(
            legacyEnvs.map((e) => saveEnvironment({ ...e, workspaceId: wsId })),
          );
        }
      }

      // Preserve previously saved collection display order if available
      const orderMap = new Map(cur.collections.map((c, idx) => [c.id, idx]));
      if (orderMap.size > 0 && collections.length > 1) {
        collections = [...collections].sort((a, b) => {
          const ia = orderMap.get(a.id) ?? Number.MAX_SAFE_INTEGER;
          const ib = orderMap.get(b.id) ?? Number.MAX_SAFE_INTEGER;
          return ia - ib;
        });
      }

      set((s) => ({
        workspaces,
        activeWorkspaceId: wsId,
        collections,
        environments,
        globals,
        history,
        cookies,
        activeEnvironmentId: environments.some((e) => e.id === s.activeEnvironmentId)
          ? s.activeEnvironmentId
          : (environments[0]?.id ?? null),
      }));
      get().persistSession();
    } catch {
      // keep locally hydrated state if backend call fails
    }
  },

  persistSession: () => {
    try {
      if (typeof window === "undefined" || !window.localStorage) return;
      const s = get();
      window.localStorage.setItem(
        SESSION_STORAGE_KEY,
        JSON.stringify({
          theme: s.theme,
          responseLayout: s.responseLayout,
          sidebarWidth: s.sidebarWidth,
          sidebarCollapsed: s.sidebarCollapsed,
          defaults: s.defaults,
          workspaces: s.workspaces,
          activeWorkspaceId: s.activeWorkspaceId,
          collections: s.collections,
          environments: s.environments,
          globals: s.globals,
          activeEnvironmentId: s.activeEnvironmentId,
          history: s.history.slice(0, 100),
          cookies: s.cookies,
          activeSidebarView: s.activeSidebarView,
          expandedCols: s.expandedCols,
          expandedFolders: s.expandedFolders,
          tabs: s.tabs,
          activeTabId: s.activeTabId,
        }),
      );
    } catch {
      // ignore quota/private-mode storage errors
    }
  },

  updateDefaults: (patch) => set((s) => ({ defaults: { ...s.defaults, ...patch } })),
  resetDefaults: () => set({ defaults: { ...DEFAULT_SETTINGS } }),

  setActiveWorkspace: (workspaceId) => {
    set({ activeWorkspaceId: workspaceId });
    if (isTauriRuntime()) {
      void (async () => {
        try {
          const [collections, environments, globals, history] = await Promise.all([
            tauriListCollections(workspaceId),
            tauriListEnvironments(workspaceId),
            tauriLoadGlobals(workspaceId),
            tauriListHistory(workspaceId),
          ]);
          set({
            collections,
            environments,
            globals,
            history,
            activeEnvironmentId: environments[0]?.id ?? null,
          });
        } catch {
          // ignore
        }
      })();
    }
  },

  addWorkspace: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (isTauriRuntime()) {
      void tauriCreateWorkspace(trimmed).then((ws) => {
        set((s) => ({
          workspaces: [...s.workspaces, ws],
          activeWorkspaceId: ws.id,
          collections: [],
          environments: [],
          globals: [],
          history: [],
          activeEnvironmentId: null,
        }));
      });
      return;
    }
    const ws: Workspace = {
      id: `ws-${Date.now()}`,
      name: trimmed,
      mode: "personal",
      revision: 1,
    };
    set((s) => ({
      workspaces: [...s.workspaces, ws],
      activeWorkspaceId: ws.id,
    }));
  },

  deleteWorkspace: (workspaceId) => {
    void tauriDeleteWorkspace(workspaceId);
    set((s) => {
      if (s.workspaces.length <= 1) return s;
      const next = s.workspaces.filter((w) => w.id !== workspaceId);
      const nextActive = s.activeWorkspaceId === workspaceId ? next[0].id : s.activeWorkspaceId;
      return {
        workspaces: next,
        activeWorkspaceId: nextActive,
      };
    });
  },

  addCollection: (col) => {
    void saveCollection(col);
    set((s) => ({
      collections: [...s.collections, col],
      expandedCols: s.expandedCols.includes(col.id) ? s.expandedCols : [...s.expandedCols, col.id],
    }));
  },

  createCollection: (name) => {
    const col: Collection = {
      id: uid("col"),
      workspaceId: get().activeWorkspaceId,
      name: name.trim() || "New Collection",
      folders: [],
      requests: [],
      revision: 1,
    };
    get().addCollection(col);
    return col;
  },

  renameCollection: (colId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        const updated: Collection = { ...c, name: trimmed, revision: c.revision + 1 };
        void saveCollection(updated);
        return updated;
      }),
    }));
  },

  reorderCollection: (sourceColId, targetColId, position) => {
    if (sourceColId === targetColId) return;
    set((s) => {
      const srcIdx = s.collections.findIndex((c) => c.id === sourceColId);
      if (srcIdx < 0) return s;
      const next = [...s.collections];
      const [moved] = next.splice(srcIdx, 1);
      const tgtIdx = next.findIndex((c) => c.id === targetColId);
      if (tgtIdx < 0) return s;
      next.splice(position === "before" ? tgtIdx : tgtIdx + 1, 0, moved);
      return { collections: next };
    });
  },

  duplicateCollection: (colId) => {
    const src = get().collections.find((c) => c.id === colId);
    if (!src) return null;
    const cloned: Collection = {
      ...src,
      id: uid("col"),
      name: `${src.name} (Copy)`,
      folders: src.folders.map((f) => cloneFolderTree(f, false)),
      requests: src.requests.map((r) => cloneRequestItem(r, false)),
      revision: 1,
    };
    void saveCollection(cloned);
    set((s) => {
      const idx = s.collections.findIndex((c) => c.id === colId);
      const next = [...s.collections];
      next.splice(idx >= 0 ? idx + 1 : next.length, 0, cloned);
      return {
        collections: next,
        expandedCols: [...s.expandedCols, cloned.id],
      };
    });
    return cloned;
  },

  deleteCollection: (colId) => {
    void tauriDeleteCollection(get().activeWorkspaceId, colId);
    set((s) => ({
      collections: s.collections.filter((c) => c.id !== colId),
    }));
  },

  createFolder: (colId, name, parentFolderId = null) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const folderId = uid("fld");
    const newFolder: Folder = { id: folderId, name: trimmed, folders: [], requests: [] };
    set((s) => {
      const nextCols = s.collections.map((c) => {
        if (c.id !== colId) return c;
        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          folders: parentFolderId
            ? insertSubfolderInFolders(c.folders, parentFolderId, newFolder)
            : [...c.folders, newFolder],
        };
        void saveCollection(updated);
        return updated;
      });
      return {
        collections: nextCols,
        expandedCols: s.expandedCols.includes(colId) ? s.expandedCols : [...s.expandedCols, colId],
        expandedFolders: [
          ...s.expandedFolders,
          ...(parentFolderId && !s.expandedFolders.includes(parentFolderId) ? [parentFolderId] : []),
          folderId,
        ],
      };
    });
  },

  deleteFolder: (colId, folderId) => {
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          folders: removeFolderFromTree(c.folders, folderId),
        };
        void saveCollection(updated);
        return updated;
      }),
      expandedFolders: s.expandedFolders.filter((id) => id !== folderId),
    }));
  },

  renameFolder: (colId, folderId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          folders: renameFolderInTree(c.folders, folderId, trimmed),
        };
        void saveCollection(updated);
        return updated;
      }),
    }));
  },

  duplicateFolder: (colId, folderId) => {
    let created: Folder | null = null;
    set((s) => {
      const nextCols = s.collections.map((c) => {
        if (c.id !== colId) return c;
        const [nextFolders, cloned] = duplicateFolderInTree(c.folders, folderId);
        if (!cloned) return c;
        created = cloned;
        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          folders: nextFolders,
        };
        void saveCollection(updated);
        return updated;
      });
      return {
        collections: nextCols,
        expandedFolders: created
          ? [...s.expandedFolders, (created as Folder).id]
          : s.expandedFolders,
      };
    });
    return created;
  },

  reorderFolder: (colId, sourceFolderId, targetFolderId, position) => {
    if (sourceFolderId === targetFolderId) return;
    set((s) => {
      const nextCols = s.collections.map((c) => {
        if (c.id !== colId) return c;
        const [withoutSource, extracted] = extractFolderFromTree(c.folders, sourceFolderId);
        if (!extracted) return c;
        // Prevent dragging a folder into itself or one of its own descendants
        if (targetFolderId && folderContainsId(extracted, targetFolderId)) {
          return c;
        }
        let nextFolders: Folder[];
        if (!targetFolderId) {
          nextFolders = [...withoutSource, extracted];
        } else {
          const [insertedFolders, ok] = insertFolderRelative(
            withoutSource,
            extracted,
            targetFolderId,
            position,
          );
          if (!ok) return c;
          nextFolders = insertedFolders;
        }
        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          folders: nextFolders,
        };
        void saveCollection(updated);
        return updated;
      });
      return {
        collections: nextCols,
        expandedFolders:
          targetFolderId && position === "inside" && !s.expandedFolders.includes(targetFolderId)
            ? [...s.expandedFolders, targetFolderId]
            : s.expandedFolders,
      };
    });
  },

  moveFolderStep: (colId, folderId, direction) => {
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        const [nextFolders, moved] = moveFolderStepInTree(c.folders, folderId, direction);
        if (!moved) return c;
        const updated: Collection = { ...c, revision: c.revision + 1, folders: nextFolders };
        void saveCollection(updated);
        return updated;
      }),
    }));
  },

  createRequestInCollection: (colId, folderId = null, protocol = "http", name) => {
    const trimmedName = name?.trim();
    const req: RequestItem = {
      id: uid("req"),
      name:
        trimmedName ||
        (protocol === "graphql"
          ? "New GraphQL Query"
          : protocol === "websocket"
            ? "New WebSocket"
            : protocol === "sse"
              ? "New SSE Stream"
              : "New Request"),
      protocol,
      method: protocol === "graphql" ? "POST" : "GET",
      url:
        protocol === "websocket"
          ? "wss://{{ws_host}}"
          : protocol === "graphql"
            ? "https://countries.trevorblades.com/"
            : "{{base_url}}/get",
      params: [],
      headers: [],
      body:
        protocol === "graphql"
          ? { mode: "graphql", query: "query {\n  __typename\n}", variables: "{}" }
          : { mode: "none" },
      preRequestScript: "",
      testScript: "",
    };
    get().addRequestToCollection(colId, req, folderId);
    if (folderId && !get().expandedFolders.includes(folderId)) {
      set((s) => ({ expandedFolders: [...s.expandedFolders, folderId] }));
    }
    get().openOrFocusRequestTab(req, colId, folderId);
    return req;
  },

  addRequestToCollection: (colId, req, folderId) => {
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        let updated: Collection;
        if (folderId) {
          const [folders] = upsertRequestInFolders(c.folders, req, folderId);
          updated = { ...c, revision: c.revision + 1, folders };
        } else {
          const exists = c.requests.some((r) => r.id === req.id);
          updated = {
            ...c,
            revision: c.revision + 1,
            requests: exists
              ? c.requests.map((r) => (r.id === req.id ? req : r))
              : [...c.requests, req],
          };
        }
        void saveCollection(updated);
        return updated;
      }),
    }));
  },

  duplicateRequest: (colId, reqId) => {
    let created: RequestItem | null = null;
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        const rootIdx = c.requests.findIndex((r) => r.id === reqId);
        if (rootIdx >= 0) {
          created = cloneRequestItem(c.requests[rootIdx], true);
          const nextReqs = [...c.requests];
          nextReqs.splice(rootIdx + 1, 0, created);
          const updated: Collection = { ...c, revision: c.revision + 1, requests: nextReqs };
          void saveCollection(updated);
          return updated;
        }
        const [nextFolders, cloned] = duplicateRequestInFolders(c.folders, reqId);
        if (!cloned) return c;
        created = cloned;
        const updated: Collection = { ...c, revision: c.revision + 1, folders: nextFolders };
        void saveCollection(updated);
        return updated;
      }),
    }));
    return created;
  },

  renameRequest: (colId, reqId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          requests: c.requests.map((r) => (r.id === reqId ? { ...r, name: trimmed } : r)),
          folders: renameRequestInFolders(c.folders, reqId, trimmed),
        };
        void saveCollection(updated);
        return updated;
      }),
      tabs: s.tabs.map((t) =>
        t.entityId === reqId
          ? {
              ...t,
              title: trimmed,
              request: t.request ? { ...t.request, name: trimmed } : t.request,
            }
          : t,
      ),
    }));
  },

  renameTab: (tabId, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const tab = get().tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (tab.collectionId && tab.entityId) {
      get().renameRequest(tab.collectionId, tab.entityId, trimmed);
      return;
    }
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              title: trimmed,
              request: t.request ? { ...t.request, name: trimmed } : t.request,
            }
          : t,
      ),
    }));
  },

  deleteRequestFromCollection: (colId, reqId) => {
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          requests: c.requests.filter((r) => r.id !== reqId),
          folders: removeRequestFromFolders(c.folders, reqId),
        };
        void saveCollection(updated);
        return updated;
      }),
    }));
  },

  reorderRequest: (colId, sourceReqId, targetReqId, position) => {
    if (sourceReqId === targetReqId) return;
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        let extracted: RequestItem | null = null;
        let nextRootReqs = c.requests;
        let nextFolders = c.folders;

        const rootSrcIdx = c.requests.findIndex((r) => r.id === sourceReqId);
        if (rootSrcIdx >= 0) {
          extracted = c.requests[rootSrcIdx];
          nextRootReqs = c.requests.filter((r) => r.id !== sourceReqId);
        } else {
          const [foldersAfterExtract, found] = extractRequestFromFolders(c.folders, sourceReqId);
          extracted = found;
          nextFolders = foldersAfterExtract;
        }
        if (!extracted) return c;

        const rootTgtIdx = nextRootReqs.findIndex((r) => r.id === targetReqId);
        if (rootTgtIdx >= 0) {
          const arr = [...nextRootReqs];
          arr.splice(position === "before" ? rootTgtIdx : rootTgtIdx + 1, 0, extracted);
          nextRootReqs = arr;
        } else {
          const [foldersAfterInsert, ok] = insertRequestRelativeInFolders(
            nextFolders,
            extracted,
            targetReqId,
            position,
          );
          if (!ok) return c;
          nextFolders = foldersAfterInsert;
        }

        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          requests: nextRootReqs,
          folders: nextFolders,
        };
        void saveCollection(updated);
        return updated;
      }),
    }));
  },

  moveRequestToFolder: (colId, reqId, targetFolderId) => {
    set((s) => {
      const nextCols = s.collections.map((c) => {
        if (c.id !== colId) return c;
        let extracted: RequestItem | null = null;
        let nextRootReqs = c.requests;
        let nextFolders = c.folders;

        const rootSrcIdx = c.requests.findIndex((r) => r.id === reqId);
        if (rootSrcIdx >= 0) {
          extracted = c.requests[rootSrcIdx];
          nextRootReqs = c.requests.filter((r) => r.id !== reqId);
        } else {
          const [foldersAfterExtract, found] = extractRequestFromFolders(c.folders, reqId);
          extracted = found;
          nextFolders = foldersAfterExtract;
        }
        if (!extracted) return c;

        if (!targetFolderId) {
          nextRootReqs = [...nextRootReqs, extracted];
        } else {
          const [foldersAfterInsert, ok] = appendRequestToFolder(
            nextFolders,
            extracted,
            targetFolderId,
          );
          if (!ok) return c;
          nextFolders = foldersAfterInsert;
        }

        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          requests: nextRootReqs,
          folders: nextFolders,
        };
        void saveCollection(updated);
        return updated;
      });
      return {
        collections: nextCols,
        expandedFolders:
          targetFolderId && !s.expandedFolders.includes(targetFolderId)
            ? [...s.expandedFolders, targetFolderId]
            : s.expandedFolders,
      };
    });
  },

  moveRequestStep: (colId, reqId, direction) => {
    set((s) => ({
      collections: s.collections.map((c) => {
        if (c.id !== colId) return c;
        const rootIdx = c.requests.findIndex((r) => r.id === reqId);
        if (rootIdx >= 0) {
          const targetIdx = direction === "up" ? rootIdx - 1 : rootIdx + 1;
          if (targetIdx < 0 || targetIdx >= c.requests.length) return c;
          const nextReqs = [...c.requests];
          const [item] = nextReqs.splice(rootIdx, 1);
          nextReqs.splice(targetIdx, 0, item);
          const updated: Collection = { ...c, revision: c.revision + 1, requests: nextReqs };
          void saveCollection(updated);
          return updated;
        }
        const [nextFolders, moved] = moveRequestStepInFolders(c.folders, reqId, direction);
        if (!moved) return c;
        const updated: Collection = { ...c, revision: c.revision + 1, folders: nextFolders };
        void saveCollection(updated);
        return updated;
      }),
    }));
  },

  saveTabToCollection: (tabId) => {
    const s = get();
    const tab = s.tabs.find((t) => t.id === tabId);
    if (!tab || !tab.request) return false;
    let targetColId = tab.collectionId ?? s.collections[0]?.id;
    if (!targetColId) {
      const created = get().createCollection("My Collection");
      targetColId = created.id;
    }

    const reqToSave: RequestItem = {
      ...tab.request,
      name: tab.request.name || tab.title,
      method: tab.method ?? tab.request.method,
      url: tab.url ?? tab.request.url,
    };

    set((state) => {
      const nextCols = state.collections.map((c) => {
        if (c.id !== targetColId) return c;
        const [nextFolders, foundInFolder] = upsertRequestInFolders(
          c.folders,
          reqToSave,
          tab.folderId,
        );
        let updated: Collection;
        if (foundInFolder) {
          updated = { ...c, revision: c.revision + 1, folders: nextFolders };
        } else {
          const exists = c.requests.some((r) => r.id === reqToSave.id);
          updated = {
            ...c,
            revision: c.revision + 1,
            requests: exists
              ? c.requests.map((r) => (r.id === reqToSave.id ? reqToSave : r))
              : [...c.requests, reqToSave],
          };
        }
        void saveCollection(updated);
        return updated;
      });
      return {
        collections: nextCols,
        tabs: state.tabs.map((t) =>
          t.id === tabId
            ? {
                ...t,
                collectionId: targetColId,
                entityId: reqToSave.id,
                dirty: false,
                request: reqToSave,
              }
            : t,
        ),
      };
    });
    get().addConsoleLog("info", `Saved "${reqToSave.name}" to collection.`);
    get().showToast(`Saved "${reqToSave.name}"`, "success");
    return true;
  },

  addEnvironment: (env) => {
    void saveEnvironment(env);
    set((s) => ({
      environments: [...s.environments, env],
      activeEnvironmentId: env.id,
    }));
  },

  updateEnvironment: (env) => {
    const bumped: Environment = { ...env, revision: (env.revision ?? 1) + 1 };
    void saveEnvironment(bumped);
    set((s) => ({
      environments: s.environments.map((e) => (e.id === bumped.id ? bumped : e)),
    }));
  },

  renameEnvironment: (envId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const existing = get().environments.find((e) => e.id === envId);
    if (!existing) return;
    const updated: Environment = {
      ...existing,
      name: trimmed,
      revision: (existing.revision ?? 1) + 1,
    };
    void saveEnvironment(updated);
    set((s) => ({
      environments: s.environments.map((e) => (e.id === envId ? updated : e)),
    }));
    get().showToast(`Renamed environment to "${trimmed}"`, "success");
  },

  duplicateEnvironment: (envId) => {
    const existing = get().environments.find((e) => e.id === envId);
    if (!existing) return null;
    const copy: Environment = {
      ...existing,
      id: uid("env"),
      name: `${existing.name} (Copy)`,
      revision: 1,
      variables: existing.variables.map((v) => ({ ...v, id: uid("var") })),
    };
    void saveEnvironment(copy);
    set((s) => ({
      environments: [...s.environments, copy],
      activeEnvironmentId: copy.id,
    }));
    get().showToast(`Duplicated "${existing.name}"`, "success");
    return copy;
  },

  deleteEnvironment: (envId) => {
    void tauriDeleteEnvironment(get().activeWorkspaceId, envId);
    set((s) => ({
      environments: s.environments.filter((e) => e.id !== envId),
      activeEnvironmentId: s.activeEnvironmentId === envId ? null : s.activeEnvironmentId,
    }));
  },

  updateGlobals: (globals) => {
    void tauriSaveGlobals(get().activeWorkspaceId, globals);
    set({ globals });
  },

  addHistoryEntry: (entry) =>
    set((s) => ({
      history: [entry, ...s.history].slice(0, 200),
    })),

  deleteHistoryEntry: (entryId) => {
    void tauriDeleteHistoryEntry(get().activeWorkspaceId, entryId);
    set((s) => ({
      history: s.history.filter((h) => h.id !== entryId),
    }));
  },

  clearHistoryList: () => {
    void tauriClearHistory(get().activeWorkspaceId);
    set({ history: [] });
  },

  setCookies: (cookies) => set({ cookies }),

  setActiveSidebarView: (view) => set({ activeSidebarView: view }),

  toggleExpandedCol: (colId) =>
    set((s) => ({
      expandedCols: s.expandedCols.includes(colId)
        ? s.expandedCols.filter((id) => id !== colId)
        : [...s.expandedCols, colId],
    })),

  toggleExpandedFolder: (folderId) =>
    set((s) => ({
      expandedFolders: s.expandedFolders.includes(folderId)
        ? s.expandedFolders.filter((id) => id !== folderId)
        : [...s.expandedFolders, folderId],
    })),

  collapseAllTree: () => set({ expandedCols: [], expandedFolders: [] }),

  openNewTab: (kind = "http", title, req, collectionId = null, folderId = null) => {
    const defaultReq: RequestItem | undefined =
      req ??
      (kind === "http" || kind === "graphql" || kind === "websocket" || kind === "sse"
        ? {
            id: `req-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            name:
              title ??
              (kind === "graphql"
                ? "GraphQL Query"
                : kind === "websocket"
                  ? "WebSocket Stream"
                  : kind === "sse"
                    ? "SSE Stream"
                    : "Untitled Request"),
            protocol: kind,
            method: kind === "graphql" ? "POST" : "GET",
            url:
              kind === "graphql"
                ? "https://countries.trevorblades.com/"
                : kind === "websocket"
                  ? "wss://echo.websocket.events"
                  : kind === "sse"
                    ? "https://stream.wikimedia.org/v2/stream/recentchange"
                    : "{{base_url}}/get",
            params: [],
            headers: [],
            auth: { type: "inherit" },
            body:
              kind === "graphql"
                ? { mode: "graphql", query: "query {\n  __typename\n}", variables: "{}" }
                : { mode: "none" },
            preRequestScript: "",
            testScript: "",
          }
        : undefined);

    const tab: WorkbenchTab = {
      id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind,
      title: title ?? defaultReq?.name ?? `${kind.toUpperCase()} Tab`,
      method: kind === "http" ? (defaultReq?.method ?? "GET") : undefined,
      url: defaultReq?.url ?? "",
      entityId: req?.id ?? defaultReq?.id ?? null,
      collectionId,
      folderId,
      dirty: !req,
      request: defaultReq,
    };
    set((s) => ({
      activeSidebarView:
        kind === "runner" ? "runner" : kind === "mcp" ? "mcp" : "collections",
      tabs: [...s.tabs, tab],
      activeTabId: tab.id,
    }));
    return tab;
  },

  openOrFocusRequestTab: (req, collectionId = null, folderId = null) => {
    const existing = get().tabs.find((t) => t.entityId === req.id);
    if (existing) {
      set({ activeTabId: existing.id, activeSidebarView: "collections" });
      return existing;
    }
    const kind: TabKind =
      req.protocol === "graphql"
        ? "graphql"
        : req.protocol === "websocket"
          ? "websocket"
          : req.protocol === "sse"
            ? "sse"
            : "http";
    return get().openNewTab(kind, req.name, req, collectionId, folderId);
  },

  setActiveTab: (tabId) => set({ activeTabId: tabId }),

  closeTab: (tabId) =>
    set((s) => {
      const next = s.tabs.filter((t) => t.id !== tabId);
      const activeTabId =
        s.activeTabId === tabId ? (next[next.length - 1]?.id ?? null) : s.activeTabId;
      return { tabs: next, activeTabId };
    }),

  closeOtherTabs: (tabId) =>
    set((s) => ({
      tabs: s.tabs.filter((t) => t.id === tabId),
      activeTabId: tabId,
    })),

  requestCloseTab: (tabId) => {
    const s = get();
    const tab = s.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (!tab.dirty) {
      s.closeTab(tabId);
      return;
    }
    s.requestConfirm({
      title: `Unsaved changes in "${tab.title}"`,
      message: "You have unsaved changes. Would you like to save them before closing this tab?",
      secondaryLabel: "Save & Close",
      onSecondary: () => {
        get().saveTabToCollection(tabId);
        get().closeTab(tabId);
      },
      confirmLabel: "Don't Save",
      onConfirm: () => get().closeTab(tabId),
    });
  },

  requestCloseOtherTabs: (tabId) => {
    const s = get();
    const dirtyOthers = s.tabs.filter((t) => t.id !== tabId && t.dirty);
    if (dirtyOthers.length === 0) {
      s.closeOtherTabs(tabId);
      return;
    }
    s.requestConfirm({
      title: `Close ${dirtyOthers.length} unsaved tab${dirtyOthers.length > 1 ? "s" : ""}?`,
      message: "Some tabs have unsaved changes that will be lost if you close them.",
      secondaryLabel: "Save All & Close",
      onSecondary: () => {
        for (const t of dirtyOthers) get().saveTabToCollection(t.id);
        get().closeOtherTabs(tabId);
      },
      confirmLabel: "Discard & Close",
      onConfirm: () => get().closeOtherTabs(tabId),
    });
  },

  requestCloseAllTabs: () => {
    const s = get();
    const dirtyTabs = s.tabs.filter((t) => t.dirty);
    if (dirtyTabs.length === 0) {
      s.closeAllTabs();
      return;
    }
    s.requestConfirm({
      title: `Close ${dirtyTabs.length} unsaved tab${dirtyTabs.length > 1 ? "s" : ""}?`,
      message: "Some tabs have unsaved changes that will be lost if you close all tabs.",
      secondaryLabel: "Save All & Close",
      onSecondary: () => {
        for (const t of dirtyTabs) get().saveTabToCollection(t.id);
        get().closeAllTabs();
      },
      confirmLabel: "Discard & Close",
      onConfirm: () => get().closeAllTabs(),
    });
  },

  closeAllTabs: () => set({ tabs: [], activeTabId: null }),

  duplicateTab: (tabId) =>
    set((s) => {
      const idx = s.tabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return s;
      const src = s.tabs[idx];
      const newReqId = `req-${Date.now()}-copy`;
      const copyReq = src.request ? { ...src.request, id: newReqId, name: `${src.title} Copy` } : undefined;
      const copy: WorkbenchTab = {
        ...src,
        id: `tab-${Date.now()}-copy`,
        entityId: newReqId,
        title: `${src.title} Copy`,
        dirty: false,
        request: copyReq,
      };
      const tabs = [...s.tabs];
      tabs.splice(idx + 1, 0, copy);
      return { tabs, activeTabId: copy.id };
    }),

  reorderTabs: (fromIndex, toIndex) =>
    set((s) => {
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= s.tabs.length ||
        toIndex >= s.tabs.length
      ) {
        return s;
      }
      const tabs = [...s.tabs];
      const [moved] = tabs.splice(fromIndex, 1);
      tabs.splice(toIndex, 0, moved);
      return { tabs };
    }),

  updateTabUrl: (tabId, url) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              url,
              dirty: true,
              request: t.request ? { ...t.request, url } : t.request,
            }
          : t,
      ),
    })),

  updateTabMethod: (tabId, method) =>
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.id === tabId
          ? {
              ...t,
              method,
              dirty: true,
              request: t.request ? { ...t.request, method } : t.request,
            }
          : t,
      ),
    })),

  updateTabRequest: (tabId, patch) =>
    set((s) => ({
      tabs: s.tabs.map((t) => {
        if (t.id !== tabId || !t.request) return t;
        const nextReq = { ...t.request, ...patch };
        return {
          ...t,
          method: t.kind === "http" ? nextReq.method : t.method,
          url: nextReq.url,
          title: nextReq.name || t.title,
          dirty: true,
          request: nextReq,
        };
      }),
    })),

  setTabConnected: (tabId, connected) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, connected } : t)),
    })),

  setTabResponse: (tabId, response) =>
    set((s) => ({
      responsesByTab: { ...s.responsesByTab, [tabId]: response },
    })),

  triggerSendActiveTab: () => set((s) => ({ sendTriggerCount: s.sendTriggerCount + 1 })),
  triggerSaveEnv: () => set((s) => ({ saveEnvTriggerCount: s.saveEnvTriggerCount + 1 })),

  setActiveEnvironment: (envId) => set({ activeEnvironmentId: envId }),

  applyScriptVariableUpdates: (envUpdates, globalUpdates) => {
    const s = get();
    const envEntries = envUpdates ? Object.entries(envUpdates) : [];
    const globalEntries = globalUpdates ? Object.entries(globalUpdates) : [];

    if (envEntries.length > 0) {
      const activeEnv = s.environments.find((e) => e.id === s.activeEnvironmentId);
      if (activeEnv) {
        let nextVars = activeEnv.variables.map((v) => ({ ...v }));
        for (const [key, val] of envEntries) {
          if (val === null) {
            nextVars = nextVars.filter((v) => v.key !== key);
          } else {
            const existing = nextVars.find((v) => v.key === key);
            if (existing) {
              existing.currentValue = val;
              existing.enabled = true;
            } else {
              nextVars.push({
                id: uid("var"),
                key,
                initialValue: "",
                currentValue: val,
                enabled: true,
                secret: false,
              });
            }
          }
        }
        get().updateEnvironment({ ...activeEnv, variables: nextVars });
      } else {
        get().addConsoleLog(
          "warn",
          "vz.environment.set(): No active environment selected — select an environment to persist variable updates.",
        );
      }
    }

    if (globalEntries.length > 0) {
      let nextGlobals = get().globals.map((v) => ({ ...v }));
      for (const [key, val] of globalEntries) {
        if (val === null) {
          nextGlobals = nextGlobals.filter((v) => v.key !== key);
        } else {
          const existing = nextGlobals.find((v) => v.key === key);
          if (existing) {
            existing.currentValue = val;
            existing.enabled = true;
          } else {
            nextGlobals.push({
              id: uid("var"),
              key,
              initialValue: "",
              currentValue: val,
              enabled: true,
              secret: false,
            });
          }
        }
      }
      get().updateGlobals(nextGlobals);
    }
  },

  collectActiveVariables: () => {
    const s = get();
    const out: VarSuggestion[] = [];
    const seen = new Set<string>();
    const activeEnv = s.environments.find((e) => e.id === s.activeEnvironmentId);
    if (activeEnv) {
      for (const v of activeEnv.variables) {
        if (v.enabled && v.key) {
          seen.add(v.key);
          out.push({
            key: v.key,
            value: v.secret ? "••••••••" : v.currentValue || v.initialValue,
            scope: "ENV",
            secret: v.secret,
          });
        }
      }
    }
    for (const v of s.globals) {
      if (v.enabled && v.key && !seen.has(v.key)) {
        seen.add(v.key);
        out.push({
          key: v.key,
          value: v.secret ? "••••••••" : v.currentValue || v.initialValue,
          scope: "GLB",
          secret: v.secret,
        });
      }
    }
    return [...out, ...DYNAMIC_VAR_SUGGESTIONS];
  },

  getActiveEnvMap: () => {
    const s = get();
    const map: Record<string, string> = {};
    for (const v of s.globals) {
      if (v.enabled && v.key) {
        map[v.key] = v.currentValue || v.initialValue;
      }
    }
    const activeEnv = s.environments.find((e) => e.id === s.activeEnvironmentId);
    if (activeEnv) {
      for (const v of activeEnv.variables) {
        if (v.enabled && v.key) {
          map[v.key] = v.currentValue || v.initialValue;
        }
      }
    }
    return map;
  },

  toggleConsole: () => set((s) => ({ consoleOpen: !s.consoleOpen })),

  clearConsoleLogs: () => set({ consoleLogs: [] }),

  addConsoleLog: (level, message) =>
    set((s) => ({
      consoleLogs: [
        ...s.consoleLogs,
        {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          level,
          message,
          timestamp: new Date().toISOString(),
        },
      ],
    })),

  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
  setVarsInspectorOpen: (open) => set({ varsInspectorOpen: open }),
  setEnvModalOpen: (open) => set({ envModalOpen: open }),
  setCookiesModalOpen: (open) => set({ cookiesModalOpen: open }),
  setPostbotOpen: (open) => set({ postbotOpen: open }),
  setImportModalOpen: (open) => set({ importModalOpen: open }),
  setCodeGenModalOpen: (open) => set({ codeGenModalOpen: open }),
  setTeamModalOpen: (open) => set({ teamModalOpen: open }),
  setSettingsModalOpen: (open) => set({ settingsModalOpen: open }),
  requestConfirm: (config) => set({ confirmDialog: config }),
  closeConfirm: () => set({ confirmDialog: null }),
  showToast: (message, variant = "success") => {
    const id = uid("toast");
    set((s) => ({
      toasts: [...s.toasts.slice(-3), { id, message, variant }],
    }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 2600);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
