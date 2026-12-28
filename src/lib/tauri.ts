import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  Collection,
  CookieItem,
  EnvVariable,
  Environment,
  FlowDocument,
  GoogleAuthState,
  GoogleAuthUser,
  GraphQLIntrospectionResult,
  HistoryEntry,
  HttpResponse,
  KeyValue,
  MockServerConfig,
  MockServerStatus,
  RequestItem,
  RequestSettings,
  RunnerSummary,
  TeamInviteSummary,
  TeamMemberSummary,
  TeamRole,
  TeamSyncStatus,
  Workspace,
} from "../types/velloz";

export const DEFAULT_REQUEST_SETTINGS: RequestSettings = {
  httpVersion: "auto",
  timeoutMs: 30_000,
  followRedirects: true,
  followOriginalHttpMethod: false,
  followAuthorizationHeader: false,
  removeRefererOnRedirect: false,
  maxRedirects: 10,
  verifySsl: true,
  proxyUrl: null,
  useCookieJar: true,
};

export function normalizeRequestItem(
  request: RequestItem,
  overrideSettings?: Partial<RequestSettings>,
): RequestItem {
  return {
    ...request,
    protocol: request.protocol ?? "http",
    params: request.params ?? [],
    headers: request.headers ?? [],
    auth: request.auth ?? { type: "inherit" },
    body: request.body ?? { mode: "none" },
    preRequestScript: request.preRequestScript ?? "",
    testScript: request.testScript ?? "",
    settings: {
      ...DEFAULT_REQUEST_SETTINGS,
      ...(overrideSettings ?? {}),
      ...(request.settings ?? {}),
    },
    examples: request.examples ?? [],
  };
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function listenEvent<T>(
  eventName: string,
  handler: (payload: T) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<T>(eventName, (ev) => handler(ev.payload));
}

export async function listWorkspaces(): Promise<Workspace[]> {
  if (!isTauriRuntime()) return [];
  return invoke<Workspace[]>("list_workspaces");
}

export async function createWorkspace(name: string): Promise<Workspace> {
  if (!isTauriRuntime()) {
    return { id: `ws-${Date.now()}`, name, mode: "personal", revision: 1 };
  }
  return invoke<Workspace>("create_workspace", { name });
}

export async function renameWorkspace(workspaceId: string, name: string): Promise<Workspace> {
  if (!isTauriRuntime()) {
    return { id: workspaceId, name, mode: "personal", revision: 1 };
  }
  return invoke<Workspace>("rename_workspace", { workspaceId, name });
}

export async function deleteWorkspace(workspaceId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_workspace", { workspaceId });
}

export async function listCollections(workspaceId: string): Promise<Collection[]> {
  if (!isTauriRuntime()) return [];
  return invoke<Collection[]>("list_collections", { workspaceId });
}

function normalizeFolder(folder: Collection["folders"][number]): Collection["folders"][number] {
  return {
    ...folder,
    folders: (folder.folders ?? []).map(normalizeFolder),
    requests: (folder.requests ?? []).map((r) => normalizeRequestItem(r)),
  };
}

export function normalizeCollection(collection: Collection): Collection {
  return {
    ...collection,
    folders: (collection.folders ?? []).map(normalizeFolder),
    requests: (collection.requests ?? []).map((r) => normalizeRequestItem(r)),
  };
}

export async function saveCollection(collection: Collection): Promise<Collection> {
  const normalized = normalizeCollection(collection);
  if (!isTauriRuntime()) return normalized;
  return invoke<Collection>("save_collection", { collection: normalized });
}

export async function deleteCollection(workspaceId: string, collectionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_collection", { workspaceId, collectionId });
}

export async function exportCollectionPostman(collection: Collection): Promise<string> {
  const normalized = normalizeCollection(collection);
  if (!isTauriRuntime()) return JSON.stringify(normalized, null, 2);
  return invoke<string>("export_collection_postman", { collection: normalized });
}

export async function exportCollectionOpenApi(
  collection: Collection,
): Promise<{ json: string; skipped: string[] }> {
  const normalized = normalizeCollection(collection);
  if (!isTauriRuntime()) return { json: JSON.stringify(normalized, null, 2), skipped: [] };
  return invoke<{ json: string; skipped: string[] }>("export_collection_openapi", {
    collection: normalized,
  });
}

export async function writeTextFile(path: string, content: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("write_text_file", { path, content });
}

export async function listEnvironments(workspaceId: string): Promise<Environment[]> {
  if (!isTauriRuntime()) return [];
  return invoke<Environment[]>("list_environments", { workspaceId });
}

export async function saveEnvironment(environment: Environment): Promise<Environment> {
  if (!isTauriRuntime()) return environment;
  return invoke<Environment>("save_environment", { environment });
}

export async function deleteEnvironment(workspaceId: string, environmentId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_environment", { workspaceId, environmentId });
}

export async function exportEnvironmentPostman(environment: Environment): Promise<string> {
  if (!isTauriRuntime()) return JSON.stringify(environment, null, 2);
  return invoke<string>("export_environment_postman", { environment });
}

export async function loadGlobals(workspaceId: string): Promise<EnvVariable[]> {
  if (!isTauriRuntime()) return [];
  return invoke<EnvVariable[]>("load_globals", { workspaceId });
}

export async function saveGlobals(workspaceId: string, globals: EnvVariable[]): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("save_globals", { workspaceId, globals });
}

export async function listCookies(): Promise<CookieItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<CookieItem[]>("list_cookies");
}

export async function upsertCookie(cookie: CookieItem): Promise<CookieItem[]> {
  if (!isTauriRuntime()) return [cookie];
  return invoke<CookieItem[]>("upsert_cookie", { cookie });
}

export async function deleteCookie(cookieId: string): Promise<CookieItem[]> {
  if (!isTauriRuntime()) return [];
  return invoke<CookieItem[]>("delete_cookie", { cookieId });
}

export async function clearCookies(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("clear_cookies");
}

export async function listHistory(workspaceId: string): Promise<HistoryEntry[]> {
  if (!isTauriRuntime()) return [];
  return invoke<HistoryEntry[]>("list_history", { workspaceId });
}

export async function deleteHistoryEntry(workspaceId: string, entryId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_history_entry", { workspaceId, entryId });
}

export async function clearHistory(workspaceId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("clear_history", { workspaceId });
}

export async function loadFlows(workspaceId: string): Promise<FlowDocument[]> {
  if (!isTauriRuntime()) return [];
  return invoke<FlowDocument[]>("load_flows", { workspaceId });
}

export async function saveFlow(flow: FlowDocument): Promise<FlowDocument> {
  if (!isTauriRuntime()) return flow;
  return invoke<FlowDocument>("save_flow", { flow });
}

export async function deleteFlow(workspaceId: string, flowId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_flow", { workspaceId, flowId });
}

export async function sendHttpRequest(
  workspaceId: string,
  request: RequestItem,
  envVars: Record<string, string>,
  overrideSettings?: Partial<RequestSettings>,
): Promise<HttpResponse> {
  return invoke<HttpResponse>("send_http_request", {
    workspaceId,
    request: normalizeRequestItem(request, overrideSettings),
    envVars,
  });
}

export async function introspectGraphql(
  request: RequestItem,
  envVars: Record<string, string>,
): Promise<GraphQLIntrospectionResult> {
  return invoke<GraphQLIntrospectionResult>("introspect_graphql", {
    request: normalizeRequestItem(request),
    envVars,
  });
}

export async function generateCodeSnippet(
  request: RequestItem,
  target: string,
  envVars: Record<string, string>,
): Promise<string> {
  const normalized = normalizeRequestItem(request);
  if (!isTauriRuntime()) {
    return `curl --location --request ${normalized.method} '${normalized.url}'`;
  }
  return invoke<string>("generate_code_snippet", { request: normalized, target, envVars });
}

export async function importCurlCommand(command: string): Promise<RequestItem> {
  return invoke<RequestItem>("import_curl_command", { command });
}

export async function importPostmanCollectionJson(
  workspaceId: string,
  rawJson: string,
): Promise<Collection> {
  return invoke<Collection>("import_postman_collection_json", { workspaceId, rawJson });
}

export async function importPostmanEnvironmentJson(
  workspaceId: string,
  rawJson: string,
): Promise<Environment> {
  return invoke<Environment>("import_postman_environment_json", { workspaceId, rawJson });
}

export async function importOpenApiSpec(
  workspaceId: string,
  rawSpec: string,
): Promise<Collection> {
  return invoke<Collection>("import_openapi_spec", { workspaceId, rawSpec });
}

export async function runCollection(options: {
  runId?: string;
  workspaceId: string;
  collectionId: string;
  folderId?: string | null;
  environmentId?: string | null;
  iterations: number;
  delayMs: number;
  iterationData?: Record<string, string>[];
}): Promise<RunnerSummary> {
  return invoke<RunnerSummary>("run_collection", { options });
}

export async function stopCollectionRun(runId: string): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  return invoke<boolean>("stop_collection_run", { runId });
}

export async function listMockServers(workspaceId: string): Promise<MockServerStatus[]> {
  if (!isTauriRuntime()) return [];
  return invoke<MockServerStatus[]>("list_mock_servers", { workspaceId });
}

export async function saveMockServer(config: MockServerConfig): Promise<MockServerConfig> {
  if (!isTauriRuntime()) return config;
  return invoke<MockServerConfig>("save_mock_server", { config });
}

export async function startMockServer(config: MockServerConfig): Promise<MockServerStatus> {
  if (!isTauriRuntime()) {
    return {
      config,
      running: true,
      baseUrl: `http://127.0.0.1:${config.port}`,
    };
  }
  return invoke<MockServerStatus>("start_mock_server", { config });
}

export async function stopMockServer(mockId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("stop_mock_server", { mockId });
}

export async function deleteMockServer(workspaceId: string, mockId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_mock_server", { workspaceId, mockId });
}

export async function connectWs(connectionId: string, url: string): Promise<void> {
  await invoke("connect_ws", { connectionId, url });
}

export async function sendWs(
  connectionId: string,
  payload: string,
  isBinary = false,
): Promise<void> {
  await invoke("send_ws", { connectionId, payload, isBinary });
}

export async function disconnectWs(connectionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("disconnect_ws", { connectionId });
}

export async function connectSse(
  connectionId: string,
  url: string,
  headers: KeyValue[] = [],
  verifySsl = true,
): Promise<void> {
  await invoke("connect_sse", { connectionId, url, headers, verifySsl });
}

export async function disconnectSse(connectionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("disconnect_sse", { connectionId });
}

export async function setAlwaysOnTop(alwaysOnTop: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_always_on_top", { alwaysOnTop });
}

export interface McpServerStatus {
  running: boolean;
  port: number;
  httpUrl: string;
  sseUrl: string;
  settings: {
    enabled: boolean;
    port: number;
    authToken?: string | null;
    workspaceId?: string | null;
    readOnly: boolean;
    dynamicCollectionTools: boolean;
  };
  exposedTools: string[];
  error?: string | null;
}

export async function getMcpStatus(): Promise<McpServerStatus> {
  if (!isTauriRuntime()) {
    return {
      running: false,
      port: 3745,
      httpUrl: "http://127.0.0.1:3745/mcp",
      sseUrl: "http://127.0.0.1:3745/sse",
      settings: {
        enabled: false,
        port: 3745,
        readOnly: false,
        dynamicCollectionTools: false,
      },
      exposedTools: [],
    };
  }
  return invoke<McpServerStatus>("get_mcp_status");
}

export async function startMcpServer(settings: McpServerStatus["settings"]): Promise<McpServerStatus> {
  return invoke<McpServerStatus>("start_mcp_server", { settings });
}

export async function stopMcpServer(): Promise<McpServerStatus> {
  return invoke<McpServerStatus>("stop_mcp_server");
}

const OFFLINE_TEAM_STATUS: TeamSyncStatus = {
  status: "offline",
  serverUrl: "",
  lastSeq: 0,
  outboxCount: 0,
  conflicts: [],
  presence: [],
};

export async function teamGetStatus(workspaceId: string): Promise<TeamSyncStatus> {
  if (!isTauriRuntime()) return OFFLINE_TEAM_STATUS;
  return invoke<TeamSyncStatus>("team_get_status", { workspaceId });
}

export async function firebaseCreateTeam(
  workspaceId: string,
  workspaceName: string,
): Promise<TeamSyncStatus> {
  return invoke<TeamSyncStatus>("firebase_create_team", { workspaceId, workspaceName });
}

export async function firebaseJoinTeam(
  workspaceId: string,
  inviteCode: string,
): Promise<TeamSyncStatus> {
  return invoke<TeamSyncStatus>("firebase_join_team", { workspaceId, inviteCode });
}

export async function teamSetupOwner(
  workspaceId: string,
  serverUrl: string,
  setupCode: string,
  name: string,
  workspaceName?: string,
): Promise<TeamSyncStatus> {
  return invoke<TeamSyncStatus>("team_setup_owner", {
    workspaceId,
    serverUrl,
    setupCode,
    name,
    workspaceName: workspaceName || null,
  });
}

export async function teamJoin(
  workspaceId: string,
  serverUrl: string,
  inviteCode: string,
  name: string,
): Promise<TeamSyncStatus> {
  return invoke<TeamSyncStatus>("team_join", { workspaceId, serverUrl, inviteCode, name });
}

export async function teamDisconnect(workspaceId: string): Promise<TeamSyncStatus> {
  if (!isTauriRuntime()) return OFFLINE_TEAM_STATUS;
  return invoke<TeamSyncStatus>("team_disconnect", { workspaceId });
}

export async function teamCreateInvite(
  workspaceId: string,
  role: Exclude<TeamRole, "owner">,
  expiresInDays = 7,
): Promise<{ id: string; code: string; role: TeamRole; expiresAt: string }> {
  return invoke("team_create_invite", { workspaceId, role, expiresInDays });
}

export async function teamListInvites(workspaceId: string): Promise<TeamInviteSummary[]> {
  if (!isTauriRuntime()) return [];
  return invoke<TeamInviteSummary[]>("team_list_invites", { workspaceId });
}

export async function teamRevokeInvite(workspaceId: string, inviteId: string): Promise<void> {
  await invoke("team_revoke_invite", { workspaceId, inviteId });
}

export async function teamListMembers(workspaceId: string): Promise<TeamMemberSummary[]> {
  if (!isTauriRuntime()) return [];
  return invoke<TeamMemberSummary[]>("team_list_members", { workspaceId });
}

export async function teamRevokeMember(workspaceId: string, memberId: string): Promise<void> {
  await invoke("team_revoke_member", { workspaceId, memberId });
}

export async function teamSyncNow(workspaceId: string): Promise<TeamSyncStatus> {
  if (!isTauriRuntime()) return OFFLINE_TEAM_STATUS;
  return invoke<TeamSyncStatus>("team_sync_now", { workspaceId });
}

export async function teamResolveConflict(
  workspaceId: string,
  itemType: "collection" | "folder" | "request" | "environment",
  itemId: string,
  choice: "local" | "server",
): Promise<TeamSyncStatus> {
  return invoke<TeamSyncStatus>("team_resolve_conflict", {
    workspaceId,
    itemType,
    itemId,
    choice,
  });
}

export async function teamSendPresence(
  workspaceId: string,
  requestId: string | null,
  field: string | null,
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("team_send_presence", { workspaceId, requestId, field });
}

export async function googleAuthGetState(): Promise<GoogleAuthState> {
  if (!isTauriRuntime()) {
    return { user: null, configured: false };
  }
  return invoke<GoogleAuthState>("google_auth_get_state");
}

export async function googleAuthLogin(): Promise<GoogleAuthUser> {
  if (!isTauriRuntime()) {
    throw new Error("Google OAuth desktop sign-in requires the Tauri desktop app.");
  }
  return invoke<GoogleAuthUser>("google_auth_login");
}

export async function googleAuthLogout(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("google_auth_logout");
}

export async function exportWorkspaceGitFolder(
  workspaceId: string,
  repoRoot: string,
): Promise<void> {
  await invoke("export_workspace_git_folder", { workspaceId, repoRoot });
}

export async function importWorkspaceGitFolder(
  workspaceId: string,
  repoRoot: string,
): Promise<[number, number]> {
  return invoke<[number, number]>("import_workspace_git_folder", { workspaceId, repoRoot });
}

export interface OtaUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  available: boolean;
  releaseNotes?: string | null;
  downloadUrl?: string | null;
  source: string;
  message: string;
  checkedAt: string;
}

export async function checkOtaUpdate(
  githubRepo?: string,
  customManifestUrl?: string,
): Promise<OtaUpdateInfo> {
  if (!isTauriRuntime()) {
    return {
      currentVersion: "1.0.0",
      latestVersion: "1.0.0",
      available: false,
      source: "browser-preview",
      message: "OTA checks run inside the Tauri desktop app.",
      checkedAt: new Date().toISOString(),
    };
  }
  return invoke<OtaUpdateInfo>("check_ota_update", {
    githubRepo: githubRepo || null,
    customManifestUrl: customManifestUrl || null,
  });
}
