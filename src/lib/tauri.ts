import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  Collection,
  CookieItem,
  Environment,
  GraphQLIntrospectionResult,
  HistoryEntry,
  HttpResponse,
  KeyValue,
  MockServerConfig,
  MockServerStatus,
  RequestItem,
  RunnerSummary,
  Workspace,
} from "../types/velloz";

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
  return invoke<Workspace>("create_workspace", { name });
}

export async function deleteWorkspace(workspaceId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_workspace", { workspaceId });
}

export async function listCollections(workspaceId: string): Promise<Collection[]> {
  if (!isTauriRuntime()) return [];
  return invoke<Collection[]>("list_collections", { workspaceId });
}

export async function saveCollection(collection: Collection): Promise<Collection> {
  if (!isTauriRuntime()) return collection;
  return invoke<Collection>("save_collection", { collection });
}

export async function deleteCollection(workspaceId: string, collectionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("delete_collection", { workspaceId, collectionId });
}

export async function exportCollectionPostman(collection: Collection): Promise<string> {
  if (!isTauriRuntime()) return JSON.stringify(collection, null, 2);
  return invoke<string>("export_collection_postman", { collection });
}

export async function listEnvironments(workspaceId: string): Promise<Environment[]> {
  if (!isTauriRuntime()) return [];
  return invoke<Environment[]>("list_environments", { workspaceId });
}

export async function saveEnvironment(environment: Environment): Promise<Environment> {
  if (!isTauriRuntime()) return environment;
  return invoke<Environment>("save_environment", { environment });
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

export async function clearHistory(workspaceId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("clear_history", { workspaceId });
}

export async function sendHttpRequest(
  workspaceId: string,
  request: RequestItem,
  envVars: Record<string, string>,
): Promise<HttpResponse> {
  return invoke<HttpResponse>("send_http_request", { workspaceId, request, envVars });
}

export async function introspectGraphql(
  request: RequestItem,
  envVars: Record<string, string>,
): Promise<GraphQLIntrospectionResult> {
  return invoke<GraphQLIntrospectionResult>("introspect_graphql", { request, envVars });
}

export async function generateCodeSnippet(
  request: RequestItem,
  target: string,
  envVars: Record<string, string>,
): Promise<string> {
  if (!isTauriRuntime()) {
    return `curl --location --request ${request.method} '${request.url}'`;
  }
  return invoke<string>("generate_code_snippet", { request, target, envVars });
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
  workspaceId: string;
  collectionId: string;
  folderId?: string | null;
  environmentId?: string | null;
  iterations: number;
  delayMs: number;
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

export async function startMockServer(config: MockServerConfig): Promise<MockServerStatus> {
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

export interface AiAssistantResult {
  action: string;
  source: string;
  title: string;
  summary: string;
  diagnostics: { severity: string; title: string; detail: string }[];
  generatedCode?: string | null;
  codeLanguage?: string | null;
  patches: {
    label: string;
    description: string;
    setHeader?: [string, string] | null;
    setTestScript?: string | null;
    setPreRequestScript?: string | null;
    disableSslVerify?: boolean;
  }[];
  suggestedEndpoints: { name: string; method: string; url: string; description: string }[];
}

export async function runPostbotAssistant(input: {
  action: "fix_response" | "visualize" | "write_tests" | "debug" | "explore";
  request: RequestItem;
  response?: HttpResponse | null;
  customPrompt?: string;
  provider?: "smart_local" | "gemini" | "open_ai" | "ollama";
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}): Promise<AiAssistantResult> {
  if (!isTauriRuntime()) {
    return {
      action: input.action,
      source: "smart-local",
      title: `Postbot (${input.action})`,
      summary: `Analyzed ${input.request.method} ${input.request.url} in browser preview mode.`,
      diagnostics: [
        {
          severity: "ok",
          title: "Smart Local Ready",
          detail: "Run inside Tauri desktop app for full Rust Postbot & LLM backends.",
        },
      ],
      patches: [],
      suggestedEndpoints: [],
    };
  }
  return invoke<AiAssistantResult>("run_postbot_assistant", { input });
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

export interface LocalTeamServerStatus {
  running: boolean;
  port: number;
  listenUrl: string;
  lanUrls: string[];
}

export async function getTeamServerStatus(): Promise<LocalTeamServerStatus> {
  if (!isTauriRuntime()) {
    return { running: false, port: 3746, listenUrl: "", lanUrls: [] };
  }
  return invoke<LocalTeamServerStatus>("get_team_server_status");
}

export async function startTeamServer(port: number): Promise<LocalTeamServerStatus> {
  return invoke<LocalTeamServerStatus>("start_team_server", { port });
}

export async function stopTeamServer(): Promise<LocalTeamServerStatus> {
  return invoke<LocalTeamServerStatus>("stop_team_server");
}

export async function getFirebaseSecurityRules(): Promise<string> {
  if (!isTauriRuntime()) return '{"rules":{}}';
  return invoke<string>("get_firebase_security_rules");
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
