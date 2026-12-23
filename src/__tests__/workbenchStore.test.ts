import { beforeEach, describe, expect, it } from "vitest";
import { normalizeRequestItem } from "../lib/tauri";
import { STANDALONE_COLLECTION_ID } from "../store/defaults";
import { useWorkbenchStore } from "../store/useWorkbenchStore";

const initialState = useWorkbenchStore.getState();

describe("useWorkbenchStore", () => {
  beforeEach(() => {
    useWorkbenchStore.setState(initialState, true);
  });

  it("starts with a clean empty workspace", () => {
    const s = useWorkbenchStore.getState();
    expect(s.collections).toEqual([]);
    expect(s.environments).toEqual([]);
    expect(s.globals).toEqual([]);
    expect(s.history).toEqual([]);
    expect(s.tabs).toEqual([]);
    expect(s.activeTabId).toBeNull();
  });

  it("supports tab creation, reordering, duplication, focus-without-duplicate, and save", () => {
    const store = useWorkbenchStore.getState();
    const first = store.openNewTab("http", "First Request");
    const created = store.openNewTab("graphql", "GQL Query");
    expect(useWorkbenchStore.getState().tabs.length).toBe(2);

    const createdIdx = useWorkbenchStore.getState().tabs.findIndex((t) => t.id === created.id);
    useWorkbenchStore.getState().reorderTabs(createdIdx, 0);
    expect(useWorkbenchStore.getState().tabs[0].id).toBe(created.id);

    useWorkbenchStore.getState().duplicateTab(created.id);
    expect(useWorkbenchStore.getState().tabs.length).toBe(3);

    // Save creates a collection automatically if empty and clears dirty
    useWorkbenchStore.getState().updateTabRequest(first.id, {
      url: "https://api.velloz.dev/v2/users",
    });
    expect(useWorkbenchStore.getState().tabs.find((t) => t.id === first.id)?.dirty).toBe(true);
    useWorkbenchStore.getState().saveTabToCollection(first.id);
    expect(useWorkbenchStore.getState().tabs.find((t) => t.id === first.id)?.dirty).toBe(false);
    expect(useWorkbenchStore.getState().collections).toHaveLength(1);

    // Focusing an existing collection request tab does not create a duplicate
    const savedCol = useWorkbenchStore.getState().collections[0];
    const savedReq = savedCol.requests[0];
    const beforeFocusCount = useWorkbenchStore.getState().tabs.length;
    useWorkbenchStore.getState().openOrFocusRequestTab(savedReq, savedCol.id, null);
    expect(useWorkbenchStore.getState().tabs.length).toBe(beforeFocusCount);
  });

  it("supports collection and folder CRUD", () => {
    const col = useWorkbenchStore.getState().createCollection("Payments API");
    expect(useWorkbenchStore.getState().collections.some((c) => c.id === col.id)).toBe(true);

    useWorkbenchStore.getState().createFolder(col.id, "Checkout");
    expect(
      useWorkbenchStore.getState().collections.find((c) => c.id === col.id)?.folders[0].name,
    ).toBe("Checkout");

    useWorkbenchStore.getState().deleteCollection(col.id);
    expect(useWorkbenchStore.getState().collections.some((c) => c.id === col.id)).toBe(false);
  });

  it("quick-edits active environment variables and resolves global overrides", () => {
    const env = {
      id: "env-dev",
      workspaceId: "ws-default",
      name: "Dev",
      revision: 1,
      variables: [
        {
          id: "var-base",
          key: "base_url",
          initialValue: "https://httpbin.org",
          currentValue: "https://httpbin.org",
          enabled: true,
          secret: false,
        },
      ],
    };
    useWorkbenchStore.getState().addEnvironment(env);
    useWorkbenchStore.getState().updateGlobals([
      {
        id: "glb-1",
        key: "client_version",
        initialValue: "1.0.0",
        currentValue: "1.0.0",
        enabled: true,
        secret: false,
      },
    ]);

    useWorkbenchStore.getState().updateEnvironment({
      ...env,
      name: "Dev Updated",
      variables: [
        ...env.variables,
        {
          id: "var-api",
          key: "apiKey",
          initialValue: "init",
          currentValue: "override",
          enabled: true,
          secret: true,
        },
      ],
    });
    const updated = useWorkbenchStore.getState().environments.find((e) => e.id === env.id);
    expect(updated?.name).toBe("Dev Updated");
    expect(useWorkbenchStore.getState().getActiveEnvMap().apiKey).toBe("override");

    const resolved = useWorkbenchStore.getState().collectActiveVariables();
    expect(resolved.some((v) => v.key === "apiKey" && v.scope === "ENV")).toBe(true);
    expect(resolved.some((v) => v.scope === "GLB")).toBe(true);
  });

  it("toggles theme, response layout, and clamps sidebar width", () => {
    expect(useWorkbenchStore.getState().theme).toBe("light");
    useWorkbenchStore.getState().toggleTheme();
    expect(useWorkbenchStore.getState().theme).toBe("dark");

    useWorkbenchStore.getState().setResponseLayout("right");
    expect(useWorkbenchStore.getState().responseLayout).toBe("right");

    useWorkbenchStore.getState().setSidebarWidth(100);
    expect(useWorkbenchStore.getState().sidebarWidth).toBe(240);
    useWorkbenchStore.getState().setSidebarWidth(900);
    expect(useWorkbenchStore.getState().sidebarWidth).toBe(420);
  });

  it("reorders, nests, moves out of folder, duplicates, and deletes folders and child requests safely", () => {
    const col = useWorkbenchStore.getState().createCollection("Suite");
    useWorkbenchStore.getState().createFolder(col.id, "Users");
    useWorkbenchStore.getState().createFolder(col.id, "Catalog");
    useWorkbenchStore.getState().createFolder(col.id, "Realtime");

    const [fUsers, fCatalog, fRealtime] = useWorkbenchStore
      .getState()
      .collections[0].folders.map((f) => f.id);

    const r1 = useWorkbenchStore.getState().createRequestInCollection(col.id, fUsers, "http");
    const r2 = useWorkbenchStore.getState().createRequestInCollection(col.id, fUsers, "http");
    const r3 = useWorkbenchStore.getState().createRequestInCollection(col.id, fUsers, "http");

    // Reorder folders
    useWorkbenchStore.getState().reorderFolder(col.id, fRealtime, fUsers, "before");
    expect(useWorkbenchStore.getState().collections[0].folders.map((f) => f.id)).toEqual([
      fRealtime,
      fUsers,
      fCatalog,
    ]);

    // Move folder step down
    useWorkbenchStore.getState().moveFolderStep(col.id, fRealtime, "down");
    expect(useWorkbenchStore.getState().collections[0].folders.map((f) => f.id)).toEqual([
      fUsers,
      fRealtime,
      fCatalog,
    ]);

    // Duplicate folder (deep-clones children with fresh unique IDs)
    const clonedFolder = useWorkbenchStore.getState().duplicateFolder(col.id, fUsers);
    expect(clonedFolder).not.toBeNull();
    expect(clonedFolder?.name).toBe("Users (Copy)");
    expect(clonedFolder?.requests.length).toBe(3);
    expect(clonedFolder?.requests[0].id).not.toBe(r1.id);

    // Nest cloned folder inside fCatalog, then guard against self/descendant cycle
    useWorkbenchStore.getState().reorderFolder(col.id, clonedFolder!.id, fCatalog, "inside");
    expect(
      useWorkbenchStore
        .getState()
        .collections[0].folders.find((f) => f.id === fCatalog)!
        .folders.map((f) => f.id),
    ).toContain(clonedFolder!.id);
    useWorkbenchStore.getState().reorderFolder(col.id, fCatalog, clonedFolder!.id, "inside");
    expect(useWorkbenchStore.getState().collections[0].folders.some((f) => f.id === fCatalog)).toBe(
      true,
    );

    // Move nested subfolder OUT of fCatalog back to collection root
    useWorkbenchStore.getState().reorderFolder(col.id, clonedFolder!.id, null, "inside");
    expect(
      useWorkbenchStore.getState().collections[0].folders.some((f) => f.id === clonedFolder!.id),
    ).toBe(true);

    // Delete folder
    useWorkbenchStore.getState().deleteFolder(col.id, clonedFolder!.id);
    expect(
      useWorkbenchStore.getState().collections[0].folders.some((f) => f.id === clonedFolder!.id),
    ).toBe(false);

    // Reorder child requests within folder
    useWorkbenchStore.getState().reorderRequest(col.id, r3.id, r1.id, "before");
    expect(
      useWorkbenchStore
        .getState()
        .collections[0].folders.find((f) => f.id === fUsers)!
        .requests.map((r) => r.id),
    ).toEqual([r3.id, r1.id, r2.id]);

    // Move request OUT of folder to collection root
    useWorkbenchStore.getState().moveRequestToFolder(col.id, r3.id, null);
    expect(useWorkbenchStore.getState().collections[0].requests.map((r) => r.id)).toContain(r3.id);
    expect(
      useWorkbenchStore
        .getState()
        .collections[0].folders.find((f) => f.id === fUsers)!
        .requests.some((r) => r.id === r3.id),
    ).toBe(false);

    // Duplicate & delete request at root
    const clonedReq = useWorkbenchStore.getState().duplicateRequest(col.id, r3.id);
    expect(clonedReq?.name).toBe(`${r3.name} (Copy)`);
    useWorkbenchStore.getState().deleteRequestFromCollection(col.id, clonedReq!.id);
    expect(
      useWorkbenchStore.getState().collections[0].requests.some((r) => r.id === clonedReq!.id),
    ).toBe(false);
  });

  it("normalizes RequestItem with default settings and auth for Tauri IPC", () => {
    const col = useWorkbenchStore.getState().createCollection("Demo");
    const req = useWorkbenchStore.getState().createRequestInCollection(col.id, null, "http");
    const normalized = normalizeRequestItem(req, { timeoutMs: 15_000, verifySsl: false });
    expect(normalized.settings).toEqual({
      httpVersion: "auto",
      timeoutMs: 15_000,
      followRedirects: true,
      followOriginalHttpMethod: false,
      followAuthorizationHeader: false,
      removeRefererOnRedirect: false,
      maxRedirects: 10,
      verifySsl: false,
      proxyUrl: null,
      useCookieJar: true,
    });
    expect(normalized.auth).toEqual({ type: "inherit" });
    expect(normalized.examples).toEqual([]);
  });

  it("persists and hydrates created collections, environments, globals, and tabs across restarts", () => {
    window.localStorage?.clear();
    const col = useWorkbenchStore.getState().createCollection("Persisted API");
    useWorkbenchStore.getState().createFolder(col.id, "Auth");
    const fldId = useWorkbenchStore.getState().collections[0].folders[0].id;
    const req = useWorkbenchStore.getState().createRequestInCollection(col.id, fldId, "http");
    useWorkbenchStore.getState().addEnvironment({
      id: "env-persisted",
      workspaceId: "ws-default",
      name: "Staging",
      revision: 1,
      variables: [],
    });
    useWorkbenchStore.getState().updateGlobals([
      {
        id: "glb-p1",
        key: "version",
        initialValue: "2.0",
        currentValue: "2.0",
        enabled: true,
        secret: false,
      },
    ]);

    useWorkbenchStore.getState().persistSession();

    // Simulate closing and reopening the app (reset in-memory Zustand state to empty)
    useWorkbenchStore.setState(initialState, true);
    expect(useWorkbenchStore.getState().collections).toHaveLength(0);
    expect(useWorkbenchStore.getState().environments).toHaveLength(0);

    // Hydrate on restart -> all user data is restored!
    useWorkbenchStore.getState().hydrateSession();
    const restored = useWorkbenchStore.getState();
    expect(restored.collections).toHaveLength(1);
    expect(restored.collections[0].name).toBe("Persisted API");
    expect(restored.collections[0].folders[0].requests[0].id).toBe(req.id);
    expect(restored.environments[0].name).toBe("Staging");
    expect(restored.globals[0].key).toBe("version");
    expect(restored.tabs).toHaveLength(1);
  });

  it("applies vz.environment.set and vz.globals.set updates from script execution to active environment", () => {
    useWorkbenchStore.getState().addEnvironment({
      id: "env-dev",
      workspaceId: "ws-default",
      name: "Development",
      revision: 1,
      variables: [
        {
          id: "v-tok",
          key: "token",
          initialValue: "old-token",
          currentValue: "old-token",
          enabled: true,
          secret: false,
        },
      ],
    });

    useWorkbenchStore.getState().applyScriptVariableUpdates(
      { token: "fresh-jwt-123", refresh_token: "ref-456" },
      { trace_id: "tr-999" },
    );

    const env = useWorkbenchStore.getState().environments[0];
    expect(env.variables.find((v) => v.key === "token")?.currentValue).toBe("fresh-jwt-123");
    expect(env.variables.find((v) => v.key === "refresh_token")?.currentValue).toBe("ref-456");
    expect(
      useWorkbenchStore.getState().globals.find((v) => v.key === "trace_id")?.currentValue,
    ).toBe("tr-999");

    // Unset removes variable
    useWorkbenchStore.getState().applyScriptVariableUpdates({ refresh_token: null });
    expect(
      useWorkbenchStore.getState().environments[0].variables.find((v) => v.key === "refresh_token"),
    ).toBeUndefined();
  });

  it("moves requests and folders across collections and updates open tab references", () => {
    const colA = useWorkbenchStore.getState().createCollection("Collection A");
    const colB = useWorkbenchStore.getState().createCollection("Collection B");
    useWorkbenchStore.getState().createFolder(colA.id, "Auth");
    const fldA = useWorkbenchStore.getState().collections[0].folders[0].id;
    const req = useWorkbenchStore.getState().createRequestInCollection(colA.id, fldA, "http");

    // Move request from Col A / Auth -> Col B root
    useWorkbenchStore.getState().moveRequestBetweenCollections(colA.id, req.id, colB.id, null);
    const afterReqMove = useWorkbenchStore.getState();
    expect(afterReqMove.collections[0].folders[0].requests).toHaveLength(0);
    expect(afterReqMove.collections[1].requests.map((r) => r.id)).toEqual([req.id]);
    const tab = afterReqMove.tabs.find((t) => t.entityId === req.id);
    expect(tab?.collectionId).toBe(colB.id);
    expect(tab?.folderId).toBeNull();

    // Move folder from Col A -> Col B
    useWorkbenchStore.getState().moveFolderBetweenCollections(colA.id, fldA, colB.id, null, "inside");
    const afterFldMove = useWorkbenchStore.getState();
    expect(afterFldMove.collections[0].folders).toHaveLength(0);
    expect(afterFldMove.collections[1].folders.map((f) => f.id)).toEqual([fldA]);
  });

  it("updates open tab collectionId when moving a folder across collections", () => {
    const colA = useWorkbenchStore.getState().createCollection("Col A");
    const colB = useWorkbenchStore.getState().createCollection("Col B");
    useWorkbenchStore.getState().createFolder(colA.id, "Parent");
    const parentId = useWorkbenchStore.getState().collections[0].folders[0].id;
    useWorkbenchStore.getState().createFolder(colA.id, "Child", parentId);
    const childId = useWorkbenchStore.getState().collections[0].folders[0].folders[0].id;
    const nestedReq = useWorkbenchStore.getState().createRequestInCollection(colA.id, childId, "http");

    useWorkbenchStore.getState().moveFolderBetweenCollections(colA.id, parentId, colB.id, null, "inside");
    const tab = useWorkbenchStore.getState().tabs.find((t) => t.entityId === nestedReq.id);
    expect(tab?.collectionId).toBe(colB.id);
    expect(tab?.folderId).toBe(childId);
  });

  it("destroys open tabs and cached responses when deleting request, folder, or collection", () => {
    const sampleResponse = {
      status: 200,
      statusText: "OK",
      headers: [],
      cookies: [],
      body: '{"ok":true}',
      isBinary: false,
      sizeBytes: 11,
      timing: { dnsMs: 1, tcpMs: 1, tlsMs: 1, ttfbMs: 5, downloadMs: 1, totalMs: 9 },
      tests: [],
      consoleLogs: [],
      visualizerHtml: null,
      error: null,
    };

    const colA = useWorkbenchStore.getState().createCollection("Col A");
    const colB = useWorkbenchStore.getState().createCollection("Col B");
    useWorkbenchStore.getState().createFolder(colA.id, "Auth");
    const authId = useWorkbenchStore.getState().collections[0].folders[0].id;
    useWorkbenchStore.getState().createFolder(colA.id, "OAuth", authId);
    const oauthId = useWorkbenchStore.getState().collections[0].folders[0].folders[0].id;

    const reqRootA = useWorkbenchStore.getState().createRequestInCollection(colA.id, null, "http", "Root A");
    const reqAuth = useWorkbenchStore.getState().createRequestInCollection(colA.id, authId, "http", "Login");
    const reqOAuth = useWorkbenchStore.getState().createRequestInCollection(colA.id, oauthId, "http", "Token");
    const reqB = useWorkbenchStore.getState().createRequestInCollection(colB.id, null, "http", "Other B");

    const tabByReq = (id: string) => useWorkbenchStore.getState().tabs.find((t) => t.entityId === id)!;
    for (const r of [reqRootA, reqAuth, reqOAuth, reqB]) {
      useWorkbenchStore.getState().setTabResponse(tabByReq(r.id).id, sampleResponse);
    }
    const authTabId = tabByReq(reqAuth.id).id;
    const oauthTabId = tabByReq(reqOAuth.id).id;
    const rootATabId = tabByReq(reqRootA.id).id;
    const bTabId = tabByReq(reqB.id).id;

    // 1. Delete single open request -> tab & response removed
    useWorkbenchStore.getState().setActiveTab(rootATabId);
    useWorkbenchStore.getState().deleteRequestFromCollection(colA.id, reqRootA.id);
    expect(useWorkbenchStore.getState().tabs.some((t) => t.id === rootATabId)).toBe(false);
    expect(useWorkbenchStore.getState().responsesByTab[rootATabId]).toBeUndefined();
    expect(useWorkbenchStore.getState().activeTabId).not.toBe(rootATabId);

    // 2. Delete folder -> closes Auth AND nested OAuth tabs + responses
    useWorkbenchStore.getState().setActiveTab(oauthTabId);
    useWorkbenchStore.getState().deleteFolder(colA.id, authId);
    expect(useWorkbenchStore.getState().tabs.some((t) => t.id === authTabId)).toBe(false);
    expect(useWorkbenchStore.getState().tabs.some((t) => t.id === oauthTabId)).toBe(false);
    expect(useWorkbenchStore.getState().responsesByTab[authTabId]).toBeUndefined();
    expect(useWorkbenchStore.getState().responsesByTab[oauthTabId]).toBeUndefined();
    expect(useWorkbenchStore.getState().activeTabId).toBe(bTabId);

    // 3. Delete collection -> closes all remaining tabs belonging to Col B
    useWorkbenchStore.getState().deleteCollection(colB.id);
    expect(useWorkbenchStore.getState().tabs).toHaveLength(0);
    expect(useWorkbenchStore.getState().activeTabId).toBeNull();
    expect(useWorkbenchStore.getState().responsesByTab[bTabId]).toBeUndefined();
  });

  it("updates open tab folderId when reordering a request between folder and root", () => {
    const col = useWorkbenchStore.getState().createCollection("Order Col");
    useWorkbenchStore.getState().createFolder(col.id, "Folder");
    const fldId = useWorkbenchStore.getState().collections[0].folders[0].id;
    const rootReq = useWorkbenchStore.getState().createRequestInCollection(col.id, null, "http", "Root");
    const fldReq = useWorkbenchStore.getState().createRequestInCollection(col.id, fldId, "http", "Nested");

    useWorkbenchStore.getState().reorderRequest(col.id, fldReq.id, rootReq.id, "after");
    const tab = useWorkbenchStore.getState().tabs.find((t) => t.entityId === fldReq.id);
    expect(tab?.folderId).toBeNull();
  });

  it("moves requests and folders out of a collection to standalone root and cleans up when emptied", () => {
    const col = useWorkbenchStore.getState().createCollection("Fingerprint");
    useWorkbenchStore.getState().createFolder(col.id, "Auth");
    const authId = useWorkbenchStore.getState().collections[0].folders[0].id;
    const req = useWorkbenchStore.getState().createRequestInCollection(col.id, authId, "http", "Login");

    // Move request out of collection -> standalone root
    useWorkbenchStore.getState().moveRequestToStandalone(col.id, req.id);
    const afterReq = useWorkbenchStore.getState();
    const standalone = afterReq.collections.find((c) => c.id === STANDALONE_COLLECTION_ID);
    expect(standalone?.requests.map((r) => r.id)).toEqual([req.id]);
    expect(afterReq.collections.find((c) => c.id === col.id)?.folders[0].requests).toHaveLength(0);
    const tab = afterReq.tabs.find((t) => t.entityId === req.id);
    expect(tab?.collectionId).toBe(STANDALONE_COLLECTION_ID);
    expect(tab?.folderId).toBeNull();

    // Move folder out of collection -> standalone root
    useWorkbenchStore.getState().moveFolderToStandalone(col.id, authId);
    const afterFld = useWorkbenchStore.getState();
    const standalone2 = afterFld.collections.find((c) => c.id === STANDALONE_COLLECTION_ID);
    expect(standalone2?.folders.map((f) => f.id)).toEqual([authId]);
    expect(afterFld.collections.find((c) => c.id === col.id)?.folders).toHaveLength(0);

    // Move request back into collection and delete standalone folder -> empty standalone auto-cleans
    useWorkbenchStore.getState().moveRequestBetweenCollections(STANDALONE_COLLECTION_ID, req.id, col.id, null);
    useWorkbenchStore.getState().deleteFolder(STANDALONE_COLLECTION_ID, authId);
    expect(
      useWorkbenchStore.getState().collections.some((c) => c.id === STANDALONE_COLLECTION_ID),
    ).toBe(false);
    expect(
      useWorkbenchStore.getState().collections.find((c) => c.id === col.id)?.requests.map((r) => r.id),
    ).toEqual([req.id]);
  });
});
