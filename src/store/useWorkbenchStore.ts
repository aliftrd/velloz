import { create } from "zustand";
import { applyTheme, type ThemeMode } from "../lib/theme";
import { backfillRequestParams, buildUrlWithParams, syncParamsFromUrl } from "../lib/urlParams";
import {
  clearHistory as tauriClearHistory,
  createWorkspace as tauriCreateWorkspace,
  deleteCollection as tauriDeleteCollection,
  deleteEnvironment as tauriDeleteEnvironment,
  deleteFlow as tauriDeleteFlow,
  deleteHistoryEntry as tauriDeleteHistoryEntry,
  deleteWorkspace as tauriDeleteWorkspace,
  isTauriRuntime,
  listCollections as tauriListCollections,
  listCookies as tauriListCookies,
  listEnvironments as tauriListEnvironments,
  listHistory as tauriListHistory,
  listMockServers as tauriListMockServers,
  listWorkspaces as tauriListWorkspaces,
  loadFlows as tauriLoadFlows,
  loadGlobals as tauriLoadGlobals,
  renameWorkspace as tauriRenameWorkspace,
  saveCollection,
  saveEnvironment,
  saveFlow as tauriSaveFlow,
  saveGlobals as tauriSaveGlobals,
  setAlwaysOnTop,
} from "../lib/tauri";
import {
  DYNAMIC_VAR_SUGGESTIONS,
  type Collection,
  type CookieItem,
  type EnvVariable,
  type Environment,
  type FlowDocument,
  type Folder,
  type HistoryEntry,
  type MockServerStatus,
  type RequestItem,
  type ResponseLayout,
  type SidebarView,
  type TabKind,
  type VarSuggestion,
  type WorkbenchTab,
  type Workspace,
} from "../types/velloz";
import {
  DEFAULT_SETTINGS,
  SESSION_STORAGE_KEY,
  STANDALONE_COLLECTION_ID,
  isStandaloneCollection,
  uid,
} from "./defaults";
import {
  appendRequestToFolder,
  cloneFolderTree,
  cloneRequestItem,
  collectFolderIds,
  collectFolderRequestIds,
  duplicateFolderInTree,
  duplicateRequestInFolders,
  extractFolderFromTree,
  extractRequestFromFolders,
  findFolderById,
  findRequestParentFolderId,
  folderContainsId,
  insertFolderRelative,
  insertRequestRelativeInFolders,
  insertSubfolderInFolders,
  moveFolderStepInTree,
  moveRequestStepInFolders,
  removeFolderFromTree,
  removeRequestFromFolders,
  renameFolderInTree,
  renameRequestInFolders,
  upsertRequestInFolders,
} from "./treeHelpers";
import type { WorkbenchState, WorkspaceDefaults } from "./types";

function pruneWorkbenchTabs(
  s: Pick<WorkbenchState, "tabs" | "activeTabId" | "responsesByTab">,
  shouldRemove: (tab: WorkbenchTab) => boolean,
): Pick<WorkbenchState, "tabs" | "activeTabId" | "responsesByTab"> {
  const removedIds = new Set<string>();
  const nextTabs: WorkbenchTab[] = [];
  for (const tab of s.tabs) {
    if (shouldRemove(tab)) {
      removedIds.add(tab.id);
    } else {
      nextTabs.push(tab);
    }
  }
  if (removedIds.size === 0) {
    return { tabs: s.tabs, activeTabId: s.activeTabId, responsesByTab: s.responsesByTab };
  }
  const nextResponses = { ...s.responsesByTab };
  for (const tabId of removedIds) {
    delete nextResponses[tabId];
  }
  const nextActiveTabId =
    s.activeTabId && removedIds.has(s.activeTabId)
      ? (nextTabs[nextTabs.length - 1]?.id ?? null)
      : s.activeTabId;
  return { tabs: nextTabs, activeTabId: nextActiveTabId, responsesByTab: nextResponses };
}

export function isTabAlreadySaved(tab: WorkbenchTab, collections: Collection[]): boolean {
  if (tab.dirty || !tab.request || !tab.collectionId) return false;
  const col = collections.find((c) => c.id === tab.collectionId);
  if (!col) return false;
  return (
    col.requests.some((r) => r.id === tab.request!.id) ||
    findRequestParentFolderId(col.folders, tab.request.id) !== null
  );
}

export type { ConfirmDialogConfig, ToastItem, WorkbenchState, WorkspaceDefaults } from "./types";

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
  flows: [],
  activeFlowId: null,
  environments: [],
  globals: [],
  activeEnvironmentId: null,
  history: [],
  cookies: [],
  mockServers: [],
  selectedMockId: "",
  mockHits: [],
  mockHitsPaused: false,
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
  importModalOpen: false,
  codeGenModalOpen: false,
  gitSyncModalOpen: false,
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
        flows: FlowDocument[];
        activeFlowId: string | null;
        environments: Environment[];
        globals: EnvVariable[];
        activeEnvironmentId: string | null;
        history: HistoryEntry[];
        cookies: CookieItem[];
        mockServers: MockServerStatus[];
        selectedMockId: string;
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
        flows: Array.isArray(saved.flows) ? saved.flows : s.flows,
        activeFlowId: saved.activeFlowId !== undefined ? saved.activeFlowId : s.activeFlowId,
        environments: Array.isArray(saved.environments) ? saved.environments : s.environments,
        globals: Array.isArray(saved.globals) ? saved.globals : s.globals,
        activeEnvironmentId:
          saved.activeEnvironmentId !== undefined ? saved.activeEnvironmentId : s.activeEnvironmentId,
        history: Array.isArray(saved.history) ? saved.history : s.history,
        cookies: Array.isArray(saved.cookies) ? saved.cookies : s.cookies,
        mockServers: Array.isArray(saved.mockServers) ? saved.mockServers : s.mockServers,
        selectedMockId:
          typeof saved.selectedMockId === "string" ? saved.selectedMockId : s.selectedMockId,
        activeSidebarView: saved.activeSidebarView ?? s.activeSidebarView,
        expandedCols: Array.isArray(saved.expandedCols) ? saved.expandedCols : s.expandedCols,
        expandedFolders: Array.isArray(saved.expandedFolders)
          ? saved.expandedFolders
          : s.expandedFolders,
        tabs: Array.isArray(saved.tabs)
          ? saved.tabs.map((t) =>
              t.kind === "http" && t.request
                ? { ...t, request: backfillRequestParams(t.request) }
                : t,
            )
          : s.tabs,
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

      let [collections, environments, globals, history, cookies, flows, mockServers] =
        await Promise.all([
          tauriListCollections(wsId),
          tauriListEnvironments(wsId),
          tauriLoadGlobals(wsId),
          tauriListHistory(wsId),
          tauriListCookies(),
          tauriLoadFlows(wsId),
          tauriListMockServers(wsId),
        ]);

      // One-time migration if data was previously written under "ws-default" (only for the initial single workspace)
      if (
        workspaces.length === 1 &&
        wsId !== "ws-default" &&
        collections.length === 0 &&
        environments.length === 0
      ) {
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

      set((s) => {
        const reqById = new Map<string, RequestItem>();
        const collectReqs = (folders: Folder[], reqs: RequestItem[]) => {
          for (const r of reqs) reqById.set(r.id, r);
          for (const f of folders) collectReqs(f.folders, f.requests);
        };
        for (const c of collections) collectReqs(c.folders, c.requests);

        const nextTabs = s.tabs.map((t) => {
          if (t.dirty || !t.entityId) return t;
          const fresh = reqById.get(t.entityId);
          if (!fresh) return t;
          return {
            ...t,
            title: fresh.name,
            method: fresh.method,
            url: fresh.url,
            request: t.kind === "http" ? backfillRequestParams(fresh) : fresh,
          };
        });

        return {
          workspaces,
          activeWorkspaceId: wsId,
          collections,
          flows,
          activeFlowId: flows.some((f) => f.id === s.activeFlowId)
            ? s.activeFlowId
            : (flows[0]?.id ?? null),
          environments,
          globals,
          history,
          cookies,
          mockServers,
          selectedMockId: mockServers.some((m) => m.config.id === s.selectedMockId)
            ? s.selectedMockId
            : (mockServers[0]?.config.id ?? ""),
          activeEnvironmentId: environments.some((e) => e.id === s.activeEnvironmentId)
            ? s.activeEnvironmentId
            : (environments[0]?.id ?? null),
          tabs: nextTabs,
        };
      });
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
          flows: s.flows,
          activeFlowId: s.activeFlowId,
          environments: s.environments,
          globals: s.globals,
          activeEnvironmentId: s.activeEnvironmentId,
          history: s.history.slice(0, 100),
          cookies: s.cookies,
          mockServers: s.mockServers,
          selectedMockId: s.selectedMockId,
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
          const [collections, environments, globals, history, flows, mockServers] = await Promise.all([
            tauriListCollections(workspaceId),
            tauriListEnvironments(workspaceId),
            tauriLoadGlobals(workspaceId),
            tauriListHistory(workspaceId),
            tauriLoadFlows(workspaceId),
            tauriListMockServers(workspaceId),
          ]);
          set({
            collections,
            flows,
            activeFlowId: flows[0]?.id ?? null,
            environments,
            globals,
            history,
            mockServers,
            selectedMockId: mockServers[0]?.config.id ?? "",
            mockHits: [],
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
          mockServers: [],
          selectedMockId: "",
          mockHits: [],
          activeEnvironmentId: null,
          tabs: [],
          activeTabId: null,
          responsesByTab: {},
        }));
        get().showToast(`Created workspace "${trimmed}"`, "success");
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
      tabs: [],
      activeTabId: null,
      responsesByTab: {},
    }));
    get().showToast(`Created workspace "${trimmed}"`, "success");
  },

  renameWorkspace: (workspaceId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    void tauriRenameWorkspace(workspaceId, trimmed);
    set((s) => ({
      workspaces: s.workspaces.map((w) =>
        w.id === workspaceId ? { ...w, name: trimmed, revision: (w.revision ?? 1) + 1 } : w,
      ),
    }));
    get().showToast(`Renamed workspace to "${trimmed}"`, "success");
  },

  deleteWorkspace: (workspaceId) => {
    const state = get();
    if (state.workspaces.length <= 1) return;
    const deleted = state.workspaces.find((w) => w.id === workspaceId);
    const wasActive = state.activeWorkspaceId === workspaceId;
    const next = state.workspaces.filter((w) => w.id !== workspaceId);
    const nextActive = wasActive ? next[0].id : state.activeWorkspaceId;
    void tauriDeleteWorkspace(workspaceId);
    set({
      workspaces: next,
      activeWorkspaceId: nextActive,
      ...(wasActive ? { tabs: [], activeTabId: null, responsesByTab: {} } : {}),
    });
    if (wasActive) {
      get().setActiveWorkspace(nextActive);
    }
    get().showToast(`Deleted workspace "${deleted?.name ?? "Workspace"}"`, "info");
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
    set((s) => {
      const target = s.collections.find((c) => c.id === colId);
      const removedReqIds = new Set<string>();
      const removedFolderIds = new Set<string>();
      if (target) {
        for (const r of target.requests) removedReqIds.add(r.id);
        for (const f of target.folders) {
          for (const id of collectFolderRequestIds(f)) removedReqIds.add(id);
          for (const id of collectFolderIds(f)) removedFolderIds.add(id);
        }
      }
      const pruned = pruneWorkbenchTabs(
        s,
        (t) => t.collectionId === colId || Boolean(t.entityId && removedReqIds.has(t.entityId)),
      );
      return {
        collections: s.collections.filter((c) => c.id !== colId),
        expandedCols: s.expandedCols.filter((id) => id !== colId),
        expandedFolders: s.expandedFolders.filter((id) => !removedFolderIds.has(id)),
        ...pruned,
      };
    });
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
    set((s) => {
      const col = s.collections.find((c) => c.id === colId);
      const folder = col ? findFolderById(col.folders, folderId) : null;
      const removedReqIds = folder ? collectFolderRequestIds(folder) : new Set<string>();
      const removedFolderIds = folder ? collectFolderIds(folder) : new Set<string>([folderId]);
      const pruned = pruneWorkbenchTabs(
        s,
        (t) =>
          Boolean(t.entityId && removedReqIds.has(t.entityId)) ||
          Boolean(t.folderId && removedFolderIds.has(t.folderId)),
      );
      const nextCols: Collection[] = [];
      for (const c of s.collections) {
        if (c.id !== colId) {
          nextCols.push(c);
          continue;
        }
        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          folders: removeFolderFromTree(c.folders, folderId),
        };
        if (isStandaloneCollection(updated) && updated.folders.length === 0 && updated.requests.length === 0) {
          void tauriDeleteCollection(s.activeWorkspaceId, updated.id);
        } else {
          void saveCollection(updated);
          nextCols.push(updated);
        }
      }
      return {
        collections: nextCols,
        expandedFolders: s.expandedFolders.filter((id) => !removedFolderIds.has(id)),
        ...pruned,
      };
    });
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
    set((s) => {
      const pruned = pruneWorkbenchTabs(s, (t) => t.entityId === reqId);
      const nextCols: Collection[] = [];
      for (const c of s.collections) {
        if (c.id !== colId) {
          nextCols.push(c);
          continue;
        }
        const updated: Collection = {
          ...c,
          revision: c.revision + 1,
          requests: c.requests.filter((r) => r.id !== reqId),
          folders: removeRequestFromFolders(c.folders, reqId),
        };
        if (isStandaloneCollection(updated) && updated.folders.length === 0 && updated.requests.length === 0) {
          void tauriDeleteCollection(s.activeWorkspaceId, updated.id);
        } else {
          void saveCollection(updated);
          nextCols.push(updated);
        }
      }
      return {
        collections: nextCols,
        ...pruned,
      };
    });
  },

  reorderRequest: (colId, sourceReqId, targetReqId, position) => {
    if (sourceReqId === targetReqId) return;
    set((s) => {
      let resolvedFolderId: string | null | undefined;
      const nextCols = s.collections.map((c) => {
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
          resolvedFolderId = null;
        } else {
          const [foldersAfterInsert, ok] = insertRequestRelativeInFolders(
            nextFolders,
            extracted,
            targetReqId,
            position,
          );
          if (!ok) return c;
          nextFolders = foldersAfterInsert;
          resolvedFolderId = findRequestParentFolderId(nextFolders, sourceReqId);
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
        tabs:
          resolvedFolderId === undefined
            ? s.tabs
            : s.tabs.map((t) =>
                t.entityId === sourceReqId ? { ...t, folderId: resolvedFolderId } : t,
              ),
      };
    });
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
        tabs: s.tabs.map((t) =>
          t.entityId === reqId ? { ...t, collectionId: colId, folderId: targetFolderId } : t,
        ),
      };
    });
  },

  moveRequestBetweenCollections: (
    sourceColId,
    reqId,
    targetColId,
    targetFolderId,
    targetReqId = null,
    position = "after",
  ) => {
    if (sourceColId === targetColId) {
      if (targetReqId) {
        get().reorderRequest(sourceColId, reqId, targetReqId, position);
      } else {
        get().moveRequestToFolder(sourceColId, reqId, targetFolderId);
      }
      return;
    }

    set((s) => {
      const srcCol = s.collections.find((c) => c.id === sourceColId);
      const dstCol = s.collections.find((c) => c.id === targetColId);
      if (!srcCol || !dstCol) return s;

      // 1. Extract from source collection
      let extracted: RequestItem | null = null;
      let srcRootReqs = srcCol.requests;
      let srcFolders = srcCol.folders;
      const rootSrcIdx = srcCol.requests.findIndex((r) => r.id === reqId);
      if (rootSrcIdx >= 0) {
        extracted = srcCol.requests[rootSrcIdx];
        srcRootReqs = srcCol.requests.filter((r) => r.id !== reqId);
      } else {
        const [foldersAfterExtract, found] = extractRequestFromFolders(srcCol.folders, reqId);
        extracted = found;
        srcFolders = foldersAfterExtract;
      }
      if (!extracted) return s;

      // 2. Insert into target collection
      let dstRootReqs = dstCol.requests;
      let dstFolders = dstCol.folders;
      let resolvedFolderId: string | null = targetFolderId;

      if (targetReqId) {
        const rootTargetIdx = dstCol.requests.findIndex((r) => r.id === targetReqId);
        if (rootTargetIdx >= 0) {
          dstRootReqs = [...dstCol.requests];
          dstRootReqs.splice(
            position === "before" ? rootTargetIdx : rootTargetIdx + 1,
            0,
            extracted,
          );
          resolvedFolderId = null;
        } else {
          const [foldersAfterInsert, inserted] = insertRequestRelativeInFolders(
            dstCol.folders,
            extracted,
            targetReqId,
            position,
          );
          if (!inserted) return s;
          dstFolders = foldersAfterInsert;
          // Resolve parent folder id for open tab tracking
          const findParent = (folders: Folder[]): string | null => {
            for (const f of folders) {
              if (f.requests.some((r) => r.id === targetReqId)) return f.id;
              const sub = findParent(f.folders);
              if (sub) return sub;
            }
            return null;
          };
          resolvedFolderId = findParent(dstFolders);
        }
      } else if (targetFolderId) {
        const [foldersAfterInsert, ok] = appendRequestToFolder(
          dstCol.folders,
          extracted,
          targetFolderId,
        );
        if (!ok) return s;
        dstFolders = foldersAfterInsert;
      } else {
        dstRootReqs = [...dstCol.requests, extracted];
      }

      const updatedSrc: Collection = {
        ...srcCol,
        revision: srcCol.revision + 1,
        requests: srcRootReqs,
        folders: srcFolders,
      };
      const updatedDst: Collection = {
        ...dstCol,
        revision: dstCol.revision + 1,
        requests: dstRootReqs,
        folders: dstFolders,
      };
      const srcEmptyStandalone =
        isStandaloneCollection(updatedSrc) &&
        updatedSrc.folders.length === 0 &&
        updatedSrc.requests.length === 0;
      if (srcEmptyStandalone) {
        void tauriDeleteCollection(s.activeWorkspaceId, updatedSrc.id);
      } else {
        void saveCollection(updatedSrc);
      }
      void saveCollection(updatedDst);

      return {
        collections: s.collections.flatMap((c) => {
          if (c.id === sourceColId) return srcEmptyStandalone ? [] : [updatedSrc];
          if (c.id === targetColId) return [updatedDst];
          return [c];
        }),
        expandedCols: s.expandedCols.includes(targetColId)
          ? s.expandedCols
          : [...s.expandedCols, targetColId],
        expandedFolders:
          resolvedFolderId && !s.expandedFolders.includes(resolvedFolderId)
            ? [...s.expandedFolders, resolvedFolderId]
            : s.expandedFolders,
        tabs: s.tabs.map((t) =>
          t.entityId === reqId
            ? { ...t, collectionId: targetColId, folderId: resolvedFolderId }
            : t,
        ),
      };
    });
  },

  moveFolderBetweenCollections: (
    sourceColId,
    folderId,
    targetColId,
    targetFolderId,
    position = "inside",
  ) => {
    if (sourceColId === targetColId) {
      get().reorderFolder(sourceColId, folderId, targetFolderId, position);
      return;
    }

    set((s) => {
      const srcCol = s.collections.find((c) => c.id === sourceColId);
      const dstCol = s.collections.find((c) => c.id === targetColId);
      if (!srcCol || !dstCol) return s;

      const [srcFolders, extracted] = extractFolderFromTree(srcCol.folders, folderId);
      if (!extracted) return s;

      let dstFolders = dstCol.folders;
      if (!targetFolderId) {
        dstFolders = [...dstCol.folders, extracted];
      } else {
        const [foldersAfterInsert, inserted] = insertFolderRelative(
          dstCol.folders,
          extracted,
          targetFolderId,
          position,
        );
        if (!inserted) return s;
        dstFolders = foldersAfterInsert;
      }

      const updatedSrc: Collection = {
        ...srcCol,
        revision: srcCol.revision + 1,
        folders: srcFolders,
      };
      const updatedDst: Collection = {
        ...dstCol,
        revision: dstCol.revision + 1,
        folders: dstFolders,
      };
      const srcEmptyStandalone =
        isStandaloneCollection(updatedSrc) &&
        updatedSrc.folders.length === 0 &&
        updatedSrc.requests.length === 0;
      if (srcEmptyStandalone) {
        void tauriDeleteCollection(s.activeWorkspaceId, updatedSrc.id);
      } else {
        void saveCollection(updatedSrc);
      }
      void saveCollection(updatedDst);

      const movedReqIds = collectFolderRequestIds(extracted);
      return {
        collections: s.collections.flatMap((c) => {
          if (c.id === sourceColId) return srcEmptyStandalone ? [] : [updatedSrc];
          if (c.id === targetColId) return [updatedDst];
          return [c];
        }),
        expandedCols: s.expandedCols.includes(targetColId)
          ? s.expandedCols
          : [...s.expandedCols, targetColId],
        expandedFolders:
          targetFolderId && position === "inside" && !s.expandedFolders.includes(targetFolderId)
            ? [...s.expandedFolders, targetFolderId]
            : s.expandedFolders,
        tabs: s.tabs.map((t) =>
          t.entityId && movedReqIds.has(t.entityId) ? { ...t, collectionId: targetColId } : t,
        ),
      };
    });
  },

  ensureStandaloneCollection: () => {
    const existing = get().collections.find((c) => isStandaloneCollection(c));
    if (existing) return existing;
    const standalone: Collection = {
      id: STANDALONE_COLLECTION_ID,
      workspaceId: get().activeWorkspaceId,
      name: "Standalone",
      folders: [],
      requests: [],
      revision: 1,
    };
    set((s) => ({
      collections: [standalone, ...s.collections],
      expandedCols: s.expandedCols.includes(STANDALONE_COLLECTION_ID)
        ? s.expandedCols
        : [...s.expandedCols, STANDALONE_COLLECTION_ID],
    }));
    return standalone;
  },

  moveRequestToStandalone: (sourceColId, reqId) => {
    if (sourceColId === STANDALONE_COLLECTION_ID) {
      get().moveRequestToFolder(STANDALONE_COLLECTION_ID, reqId, null);
      return;
    }
    set((s) => {
      const srcCol = s.collections.find((c) => c.id === sourceColId);
      if (!srcCol) return s;

      let extracted: RequestItem | null = null;
      let srcRootReqs = srcCol.requests;
      let srcFolders = srcCol.folders;
      const rootSrcIdx = srcCol.requests.findIndex((r) => r.id === reqId);
      if (rootSrcIdx >= 0) {
        extracted = srcCol.requests[rootSrcIdx];
        srcRootReqs = srcCol.requests.filter((r) => r.id !== reqId);
      } else {
        const [foldersAfterExtract, found] = extractRequestFromFolders(srcCol.folders, reqId);
        extracted = found;
        srcFolders = foldersAfterExtract;
      }
      if (!extracted) return s;

      const updatedSrc: Collection = {
        ...srcCol,
        revision: srcCol.revision + 1,
        requests: srcRootReqs,
        folders: srcFolders,
      };
      const existingStandalone = s.collections.find((c) => isStandaloneCollection(c));
      const updatedStandalone: Collection = existingStandalone
        ? {
            ...existingStandalone,
            revision: existingStandalone.revision + 1,
            requests: [...existingStandalone.requests, extracted],
          }
        : {
            id: STANDALONE_COLLECTION_ID,
            workspaceId: s.activeWorkspaceId,
            name: "Standalone",
            folders: [],
            requests: [extracted],
            revision: 1,
          };

      void saveCollection(updatedSrc);
      void saveCollection(updatedStandalone);

      const nextCols = existingStandalone
        ? s.collections.map((c) =>
            c.id === sourceColId
              ? updatedSrc
              : isStandaloneCollection(c)
                ? updatedStandalone
                : c,
          )
        : [updatedStandalone, ...s.collections.map((c) => (c.id === sourceColId ? updatedSrc : c))];

      return {
        collections: nextCols,
        tabs: s.tabs.map((t) =>
          t.entityId === reqId
            ? { ...t, collectionId: STANDALONE_COLLECTION_ID, folderId: null }
            : t,
        ),
      };
    });
  },

  moveFolderToStandalone: (sourceColId, folderId) => {
    if (sourceColId === STANDALONE_COLLECTION_ID) {
      get().reorderFolder(STANDALONE_COLLECTION_ID, folderId, null, "inside");
      return;
    }
    set((s) => {
      const srcCol = s.collections.find((c) => c.id === sourceColId);
      if (!srcCol) return s;

      const [srcFolders, extracted] = extractFolderFromTree(srcCol.folders, folderId);
      if (!extracted) return s;

      const updatedSrc: Collection = {
        ...srcCol,
        revision: srcCol.revision + 1,
        folders: srcFolders,
      };
      const existingStandalone = s.collections.find((c) => isStandaloneCollection(c));
      const updatedStandalone: Collection = existingStandalone
        ? {
            ...existingStandalone,
            revision: existingStandalone.revision + 1,
            folders: [...existingStandalone.folders, extracted],
          }
        : {
            id: STANDALONE_COLLECTION_ID,
            workspaceId: s.activeWorkspaceId,
            name: "Standalone",
            folders: [extracted],
            requests: [],
            revision: 1,
          };

      void saveCollection(updatedSrc);
      void saveCollection(updatedStandalone);

      const nextCols = existingStandalone
        ? s.collections.map((c) =>
            c.id === sourceColId
              ? updatedSrc
              : isStandaloneCollection(c)
                ? updatedStandalone
                : c,
          )
        : [updatedStandalone, ...s.collections.map((c) => (c.id === sourceColId ? updatedSrc : c))];

      const movedReqIds = collectFolderRequestIds(extracted);
      return {
        collections: nextCols,
        tabs: s.tabs.map((t) =>
          t.entityId && movedReqIds.has(t.entityId)
            ? { ...t, collectionId: STANDALONE_COLLECTION_ID }
            : t,
        ),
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
    if (isTabAlreadySaved(tab, s.collections)) return false;
    let targetColId =
      tab.collectionId ?? s.collections.find((c) => !isStandaloneCollection(c))?.id;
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

  setMockServers: (mockServers) =>
    set((s) => ({
      mockServers,
      selectedMockId: mockServers.some((m) => m.config.id === s.selectedMockId)
        ? s.selectedMockId
        : (mockServers[0]?.config.id ?? ""),
    })),
  setSelectedMockId: (selectedMockId) => set({ selectedMockId }),
  upsertMockServer: (server) =>
    set((s) => {
      const exists = s.mockServers.some((m) => m.config.id === server.config.id);
      return {
        mockServers: exists
          ? s.mockServers.map((m) => (m.config.id === server.config.id ? server : m))
          : [...s.mockServers, server],
        selectedMockId: s.selectedMockId || server.config.id,
      };
    }),
  updateMockServerConfig: (mockId, patch) =>
    set((s) => ({
      mockServers: s.mockServers.map((m) =>
        m.config.id === mockId
          ? {
              ...m,
              config: { ...m.config, ...patch },
              baseUrl: `http://127.0.0.1:${patch.port ?? m.config.port}`,
            }
          : m,
      ),
    })),
  refreshMockServers: async () => {
    if (!isTauriRuntime()) return;
    try {
      const listed = await tauriListMockServers(get().activeWorkspaceId);
      set((s) => {
        const remoteIds = new Set(listed.map((m) => m.config.id));
        const localOnly = s.mockServers.filter((m) => !remoteIds.has(m.config.id));
        const mockServers = [...listed, ...localOnly];
        return {
          mockServers,
          selectedMockId: mockServers.some((m) => m.config.id === s.selectedMockId)
            ? s.selectedMockId
            : (mockServers[0]?.config.id ?? ""),
        };
      });
    } catch {
      // keep in-memory mock servers if the backend list fails
    }
  },
  appendMockHit: (hit) =>
    set((s) => (s.mockHitsPaused ? s : { mockHits: [hit, ...s.mockHits].slice(0, 100) })),
  setMockHitsPaused: (mockHitsPaused) => set({ mockHitsPaused }),
  clearMockHits: () => set({ mockHits: [] }),

  setActiveFlow: (flowId) => set({ activeFlowId: flowId }),

  createFlow: (name) => {
    const trimmed = name?.trim() || "Untitled Flow";
    const flow: FlowDocument = {
      id: uid("flow"),
      workspaceId: get().activeWorkspaceId,
      name: trimmed,
      viewport: { x: 0, y: 0, zoom: 1 },
      nodes: [
        {
          id: uid("fnode"),
          kind: "start",
          title: "Start",
          x: 80,
          y: 192,
          config: {},
        },
      ],
      edges: [],
      syncExtractedToEnv: false,
      updatedAt: new Date().toISOString(),
    };
    void tauriSaveFlow(flow);
    set((s) => ({
      flows: [...s.flows, flow],
      activeFlowId: flow.id,
    }));
    get().showToast(`Created flow "${trimmed}"`, "success");
    return flow;
  },

  renameFlow: (flowId, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    set((s) => ({
      flows: s.flows.map((f) => {
        if (f.id !== flowId) return f;
        const updated: FlowDocument = {
          ...f,
          name: trimmed,
          updatedAt: new Date().toISOString(),
        };
        void tauriSaveFlow(updated);
        return updated;
      }),
    }));
  },

  duplicateFlow: (flowId) => {
    const src = get().flows.find((f) => f.id === flowId);
    if (!src) return null;
    const nodeIdMap = new Map<string, string>();
    const nodes = src.nodes.map((n) => {
      const nextId = uid("fnode");
      nodeIdMap.set(n.id, nextId);
      return {
        ...n,
        id: nextId,
        config: {
          ...n.config,
          inlineRequest: n.config.inlineRequest
            ? cloneRequestItem(n.config.inlineRequest, false)
            : n.config.inlineRequest,
          mappings: n.config.mappings?.map((m) => ({ ...m, id: uid("fmap") })),
        },
      };
    });
    const edges = src.edges.map((e) => ({
      ...e,
      id: uid("fedge"),
      sourceNodeId: nodeIdMap.get(e.sourceNodeId) ?? e.sourceNodeId,
      targetNodeId: nodeIdMap.get(e.targetNodeId) ?? e.targetNodeId,
    }));
    const copy: FlowDocument = {
      ...src,
      id: uid("flow"),
      name: `${src.name} (Copy)`,
      nodes,
      edges,
      updatedAt: new Date().toISOString(),
    };
    void tauriSaveFlow(copy);
    set((s) => ({
      flows: [...s.flows, copy],
      activeFlowId: copy.id,
    }));
    get().showToast(`Duplicated flow "${src.name}"`, "success");
    return copy;
  },

  deleteFlow: (flowId) => {
    const wsId = get().activeWorkspaceId;
    const target = get().flows.find((f) => f.id === flowId);
    void tauriDeleteFlow(wsId, flowId);
    set((s) => {
      const next = s.flows.filter((f) => f.id !== flowId);
      return {
        flows: next,
        activeFlowId: s.activeFlowId === flowId ? (next[0]?.id ?? null) : s.activeFlowId,
      };
    });
    if (target) {
      get().showToast(`Deleted flow "${target.name}"`, "info");
    }
  },

  updateFlow: (flowId, updater) => {
    set((s) => ({
      flows: s.flows.map((f) => {
        if (f.id !== flowId) return f;
        const updated: FlowDocument = {
          ...updater(f),
          updatedAt: new Date().toISOString(),
        };
        void tauriSaveFlow(updated);
        return updated;
      }),
    }));
  },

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
    const normalizedReq =
      req && kind === "http" ? backfillRequestParams(req) : req;
    const defaultReq: RequestItem | undefined =
      normalizedReq ??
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

  closeTab: (tabId) => set((s) => pruneWorkbenchTabs(s, (t) => t.id === tabId)),

  closeOtherTabs: (tabId) => set((s) => pruneWorkbenchTabs(s, (t) => t.id !== tabId)),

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

  closeAllTabs: () => set({ tabs: [], activeTabId: null, responsesByTab: {} }),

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
      tabs: s.tabs.map((t) => {
        if (t.id !== tabId) return t;
        if (t.url === url && (!t.request || t.request.url === url)) return t;
        const nextReq = t.request
          ? {
              ...t.request,
              url,
              params: t.kind === "http" ? syncParamsFromUrl(url, t.request.params) : t.request.params,
            }
          : t.request;
        return {
          ...t,
          url,
          dirty: true,
          request: nextReq,
        };
      }),
    })),

  updateTabMethod: (tabId, method) =>
    set((s) => ({
      tabs: s.tabs.map((t) => {
        if (t.id !== tabId) return t;
        if (t.method === method && (!t.request || t.request.method === method)) return t;
        return {
          ...t,
          method,
          dirty: true,
          request: t.request ? { ...t.request, method } : t.request,
        };
      }),
    })),

  updateTabRequest: (tabId, patch) =>
    set((s) => ({
      tabs: s.tabs.map((t) => {
        if (t.id !== tabId || !t.request) return t;
        const nextReq = { ...t.request, ...patch };
        if (t.kind === "http" && patch.params && patch.url === undefined) {
          nextReq.url = buildUrlWithParams(t.request.url, patch.params);
        } else if (t.kind === "http" && patch.url !== undefined && !patch.params) {
          nextReq.params = syncParamsFromUrl(patch.url, t.request.params);
        }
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
  setImportModalOpen: (open) => set({ importModalOpen: open }),
  setCodeGenModalOpen: (open) => set({ codeGenModalOpen: open }),
  setGitSyncModalOpen: (open) => set({ gitSyncModalOpen: open }),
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
