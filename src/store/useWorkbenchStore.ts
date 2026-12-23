import { create } from "zustand";
import { applyTheme, type ThemeMode } from "../lib/theme";
import { saveEnvironment, setAlwaysOnTop } from "../lib/tauri";
import {
  DYNAMIC_VAR_SUGGESTIONS,
  type Collection,
  type ConsoleLogEntry,
  type CookieItem,
  type Environment,
  type HistoryEntry,
  type HttpMethod,
  type RequestItem,
  type SidebarView,
  type TabKind,
  type VarSuggestion,
  type WorkbenchTab,
  type Workspace,
} from "../types/velloz";

interface WorkbenchState {
  theme: ThemeMode;
  alwaysOnTop: boolean;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  collections: Collection[];
  environments: Environment[];
  activeEnvironmentId: string | null;
  history: HistoryEntry[];
  cookies: CookieItem[];
  activeSidebarView: SidebarView;
  expandedCols: string[];
  expandedFolders: string[];
  tabs: WorkbenchTab[];
  activeTabId: string | null;
  consoleOpen: boolean;
  consoleLogs: ConsoleLogEntry[];
  envModalOpen: boolean;
  cookiesModalOpen: boolean;
  postbotOpen: boolean;
  importModalOpen: boolean;
  codeGenModalOpen: boolean;
  teamModalOpen: boolean;
  settingsModalOpen: boolean;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  toggleAlwaysOnTop: () => void;
  setActiveWorkspace: (workspaceId: string) => void;
  addWorkspace: (name: string) => void;
  deleteWorkspace: (workspaceId: string) => void;
  addCollection: (col: Collection) => void;
  addEnvironment: (env: Environment) => void;
  updateEnvironment: (env: Environment) => void;
  deleteEnvironment: (envId: string) => void;
  addHistoryEntry: (entry: HistoryEntry) => void;
  clearHistoryList: () => void;
  setCookies: (cookies: CookieItem[]) => void;
  setActiveSidebarView: (view: SidebarView) => void;
  toggleExpandedCol: (colId: string) => void;
  toggleExpandedFolder: (folderId: string) => void;
  collapseAllTree: () => void;
  openNewTab: (kind?: TabKind, title?: string, req?: RequestItem, collectionId?: string) => WorkbenchTab;
  setActiveTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  closeAllTabs: () => void;
  duplicateTab: (tabId: string) => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;
  updateTabUrl: (tabId: string, url: string) => void;
  updateTabMethod: (tabId: string, method: HttpMethod) => void;
  updateTabRequest: (tabId: string, patch: Partial<RequestItem>) => void;
  setActiveEnvironment: (envId: string | null) => void;
  collectActiveVariables: () => VarSuggestion[];
  getActiveEnvMap: () => Record<string, string>;
  toggleConsole: () => void;
  addConsoleLog: (level: ConsoleLogEntry["level"], message: string) => void;
  setEnvModalOpen: (open: boolean) => void;
  setCookiesModalOpen: (open: boolean) => void;
  setPostbotOpen: (open: boolean) => void;
  setImportModalOpen: (open: boolean) => void;
  setCodeGenModalOpen: (open: boolean) => void;
  setTeamModalOpen: (open: boolean) => void;
  setSettingsModalOpen: (open: boolean) => void;
}

const starterRequest: RequestItem = {
  id: "req-health",
  name: "GET Health Check",
  protocol: "http",
  method: "GET",
  url: "{{baseUrl}}/get",
  params: [],
  headers: [],
  auth: { type: "inherit" },
  body: { mode: "none" },
  preRequestScript: "",
  testScript: "",
};

const initialTab: WorkbenchTab = {
  id: "tab-welcome",
  kind: "http",
  title: "GET Health Check",
  method: "GET",
  url: "{{baseUrl}}/get",
  collectionId: "col-starter",
  dirty: false,
  request: starterRequest,
};

export const useWorkbenchStore = create<WorkbenchState>((set, get) => ({
  theme: "light",
  alwaysOnTop: false,
  workspaces: [
    {
      id: "ws-personal",
      name: "Personal Workspace",
      mode: "personal",
      revision: 1,
    },
  ],
  activeWorkspaceId: "ws-personal",
  collections: [
    {
      id: "col-starter",
      workspaceId: "ws-personal",
      name: "Velloz Starter API",
      revision: 1,
      folders: [],
      requests: [starterRequest],
    },
  ],
  environments: [
    {
      id: "env-local",
      workspaceId: "ws-personal",
      name: "Local Dev",
      revision: 1,
      variables: [
        {
          id: "var-base",
          key: "baseUrl",
          initialValue: "https://httpbin.org",
          currentValue: "https://httpbin.org",
          enabled: true,
        },
      ],
    },
  ],
  activeEnvironmentId: "env-local",
  history: [],
  cookies: [],
  activeSidebarView: "collections",
  expandedCols: ["col-starter"],
  expandedFolders: [],
  tabs: [initialTab],
  activeTabId: initialTab.id,
  consoleOpen: false,
  consoleLogs: [
    {
      id: "log-init",
      level: "info",
      message: "Velloz 1.0.0 ready — Local API Studio initialized.",
      timestamp: new Date().toISOString(),
    },
  ],
  envModalOpen: false,
  cookiesModalOpen: false,
  postbotOpen: false,
  importModalOpen: false,
  codeGenModalOpen: false,
  teamModalOpen: false,
  settingsModalOpen: false,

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

  setActiveWorkspace: (workspaceId) => set({ activeWorkspaceId: workspaceId }),

  addWorkspace: (name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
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

  deleteWorkspace: (workspaceId) =>
    set((s) => {
      if (s.workspaces.length <= 1) return s;
      const next = s.workspaces.filter((w) => w.id !== workspaceId);
      return {
        workspaces: next,
        activeWorkspaceId:
          s.activeWorkspaceId === workspaceId ? next[0].id : s.activeWorkspaceId,
      };
    }),

  addCollection: (col) =>
    set((s) => ({
      collections: [...s.collections, col],
      expandedCols: [...s.expandedCols, col.id],
    })),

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

  deleteEnvironment: (envId) =>
    set((s) => ({
      environments: s.environments.filter((e) => e.id !== envId),
      activeEnvironmentId: s.activeEnvironmentId === envId ? null : s.activeEnvironmentId,
    })),

  addHistoryEntry: (entry) =>
    set((s) => ({
      history: [entry, ...s.history].slice(0, 200),
    })),

  clearHistoryList: () => set({ history: [] }),

  setCookies: (cookies) => set({ cookies }),

  // Minimum 1 sidebar menu always active: clicking active icon keeps it active.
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

  openNewTab: (kind = "http", title, req, collectionId) => {
    const defaultReq: RequestItem | undefined =
      req ??
      (kind === "http" || kind === "graphql"
        ? {
            id: `req-${Date.now()}`,
            name: title ?? (kind === "graphql" ? "GraphQL Query" : "Untitled Request"),
            protocol: kind,
            method: kind === "graphql" ? "POST" : "GET",
            url: kind === "graphql" ? "https://countries.trevorblades.com/" : "https://httpbin.org/get",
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
      method: defaultReq?.method,
      url: defaultReq?.url ?? "",
      collectionId: collectionId ?? null,
      dirty: !req,
      request: defaultReq,
    };
    set((s) => ({ tabs: [...s.tabs, tab], activeTabId: tab.id }));
    return tab;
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

  closeAllTabs: () => set({ tabs: [], activeTabId: null }),

  duplicateTab: (tabId) =>
    set((s) => {
      const idx = s.tabs.findIndex((t) => t.id === tabId);
      if (idx === -1) return s;
      const src = s.tabs[idx];
      const copy: WorkbenchTab = {
        ...src,
        id: `tab-${Date.now()}-copy`,
        title: `${src.title} Copy`,
        dirty: false,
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
          method: nextReq.method,
          url: nextReq.url,
          title: nextReq.name || t.title,
          dirty: true,
          request: nextReq,
        };
      }),
    })),

  setActiveEnvironment: (envId) => set({ activeEnvironmentId: envId }),

  collectActiveVariables: () => {
    const s = get();
    const out: VarSuggestion[] = [];
    const activeEnv = s.environments.find((e) => e.id === s.activeEnvironmentId);
    if (activeEnv) {
      for (const v of activeEnv.variables) {
        if (v.enabled && v.key) {
          out.push({
            key: v.key,
            value: v.secret ? "••••••••" : v.currentValue || v.initialValue,
            scope: "ENV",
            secret: v.secret,
          });
        }
      }
    }
    return [...out, ...DYNAMIC_VAR_SUGGESTIONS];
  },

  getActiveEnvMap: () => {
    const s = get();
    const map: Record<string, string> = {};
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

  setEnvModalOpen: (open) => set({ envModalOpen: open }),
  setCookiesModalOpen: (open) => set({ cookiesModalOpen: open }),
  setPostbotOpen: (open) => set({ postbotOpen: open }),
  setImportModalOpen: (open) => set({ importModalOpen: open }),
  setCodeGenModalOpen: (open) => set({ codeGenModalOpen: open }),
  setTeamModalOpen: (open) => set({ teamModalOpen: open }),
  setSettingsModalOpen: (open) => set({ settingsModalOpen: open }),
}));
