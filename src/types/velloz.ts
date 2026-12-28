export type HttpMethod =
  | "GET"
  | "POST"
  | "PUT"
  | "PATCH"
  | "DELETE"
  | "HEAD"
  | "OPTIONS";

export type SidebarView =
  | "collections"
  | "flows"
  | "environments"
  | "mocks"
  | "history"
  | "runner"
  | "mcp";

export type ResponseLayout = "bottom" | "right";

export type TabKind =
  | "http"
  | "graphql"
  | "websocket"
  | "sse"
  | "collection"
  | "runner"
  | "environment"
  | "mcp";

export type WorkspaceMode = "personal" | "team" | "git" | "hybrid";

export interface Workspace {
  id: string;
  name: string;
  mode: WorkspaceMode;
  activeEnvironmentId?: string | null;
  gitFolderPath?: string | null;
  remoteWorkspaceId?: string | null;
  revision: number;
}

export interface KeyValue {
  id: string;
  key: string;
  value: string;
  initialValue?: string;
  description?: string | null;
  enabled: boolean;
  isFile?: boolean;
  filePath?: string | null;
}

export interface EnvVariable {
  id: string;
  key: string;
  initialValue: string;
  currentValue: string;
  enabled: boolean;
  secret?: boolean;
}

export interface Environment {
  id: string;
  workspaceId: string;
  name: string;
  variables: EnvVariable[];
  revision: number;
}

export interface CookieItem {
  id: string;
  domain: string;
  path: string;
  name: string;
  value: string;
  secure: boolean;
  httpOnly: boolean;
  expires?: string | null;
}

export type AuthConfig =
  | { type: "inherit" }
  | { type: "none" }
  | { type: "bearer"; token: string }
  | { type: "basic"; username: string; password: string }
  | { type: "apikey"; key: string; value: string; in: "header" | "query" }
  | {
      type: "oauth2";
      grantType: string;
      tokenUrl: string;
      authUrl?: string | null;
      clientId: string;
      clientSecret?: string | null;
      scope?: string | null;
      headerPrefix?: string | null;
      accessToken?: string | null;
    };

export type BodyConfig =
  | { mode: "none" }
  | { mode: "raw"; language: string; content: string }
  | { mode: "urlencoded"; entries: KeyValue[] }
  | { mode: "formdata"; entries: KeyValue[] }
  | { mode: "binary"; filePath: string }
  | {
      mode: "graphql";
      query: string;
      variables: string;
      operationName?: string | null;
    };

export type HttpVersionSetting = "auto" | "http1" | "http2";

export interface RequestSettings {
  httpVersion?: HttpVersionSetting;
  timeoutMs: number;
  followRedirects: boolean;
  followOriginalHttpMethod?: boolean;
  followAuthorizationHeader?: boolean;
  removeRefererOnRedirect?: boolean;
  maxRedirects: number;
  verifySsl: boolean;
  proxyUrl?: string | null;
  useCookieJar: boolean;
}

export interface SavedExample {
  id: string;
  name: string;
  status: number;
  statusText?: string;
  headers: KeyValue[];
  body: string;
}

export interface RequestItem {
  id: string;
  name: string;
  protocol?: "http" | "graphql" | "websocket" | "sse" | string;
  method: HttpMethod;
  url: string;
  description?: string;
  params: KeyValue[];
  headers: KeyValue[];
  auth?: AuthConfig;
  body: BodyConfig;
  preRequestScript: string;
  testScript: string;
  settings?: RequestSettings;
  examples?: SavedExample[];
  revision?: number;
}

export interface Folder {
  id: string;
  name: string;
  folders: Folder[];
  requests: RequestItem[];
  revision?: number;
}

export interface Collection {
  id: string;
  workspaceId: string;
  name: string;
  folders: Folder[];
  requests: RequestItem[];
  revision: number;
}

export interface ResponseTiming {
  dnsMs: number;
  tcpMs: number;
  tlsMs: number;
  ttfbMs: number;
  downloadMs: number;
  totalMs: number;
}

export interface TestResult {
  name: string;
  passed: boolean;
  error?: string | null;
}

export interface HttpResponse {
  status: number;
  statusText: string;
  headers: KeyValue[];
  cookies?: CookieItem[];
  body: string;
  isBinary: boolean;
  sizeBytes: number;
  timing: ResponseTiming;
  tests: TestResult[];
  consoleLogs: string[];
  visualizerHtml?: string | null;
  resolvedUrl?: string;
  resolvedMethod?: string;
  contentType?: string;
  error?: string | null;
  envUpdates?: Record<string, string | null>;
  globalUpdates?: Record<string, string | null>;
}

export interface HistoryEntry {
  id: string;
  workspaceId: string;
  method: HttpMethod;
  protocol?: string;
  url: string;
  status: number;
  statusText?: string;
  durationMs: number;
  sizeBytes: number;
  timestamp: string;
  request: RequestItem;
  responsePreview?: HttpResponse;
}

export interface MockServerConfig {
  id: string;
  workspaceId: string;
  collectionId: string;
  name: string;
  port: number;
  delayMs: number;
  autoStart: boolean;
}

export interface MockServerStatus {
  config: MockServerConfig;
  running: boolean;
  baseUrl: string;
  error?: string | null;
}

export interface MockHitEvent {
  mockId: string;
  method: string;
  path: string;
  status: number;
  example?: string | null;
  durationMs: number;
  timestamp: string;
}

export interface GraphQLField {
  name: string;
  description?: string | null;
  type: string;
  args: string[];
}

export interface GraphQLTypeInfo {
  kind: string;
  name: string;
  description?: string | null;
  fields: GraphQLField[];
}

export interface GraphQLIntrospectionResult {
  queries: GraphQLField[];
  mutations: GraphQLField[];
  subscriptions: GraphQLField[];
  types: GraphQLTypeInfo[];
}

export interface RunnerItemResult {
  iteration: number;
  requestId: string;
  requestName: string;
  method: string;
  url: string;
  status: number;
  statusText: string;
  durationMs: number;
  sizeBytes: number;
  tests: TestResult[];
  error?: string | null;
}

export interface RunnerSummary {
  runId: string;
  workspaceId: string;
  collectionId: string;
  collectionName: string;
  folderId?: string | null;
  iterations: number;
  durationMs: number;
  totalTests: number;
  passedTests: number;
  failedTests: number;
  errorCount: number;
  cancelled: boolean;
  results: RunnerItemResult[];
}

export interface WorkbenchTab {
  id: string;
  kind: TabKind;
  title: string;
  method?: HttpMethod;
  url?: string;
  entityId?: string | null;
  collectionId?: string | null;
  folderId?: string | null;
  dirty: boolean;
  connected?: boolean;
  request?: RequestItem;
}

export interface ConsoleLogEntry {
  id: string;
  level: "info" | "warn" | "error" | "network";
  message: string;
  timestamp: string;
}

export interface VarSuggestion {
  key: string;
  value: string;
  scope: "ENV" | "COL" | "GLB" | "DYN";
  secret?: boolean;
}

export const DYNAMIC_VAR_SUGGESTIONS: VarSuggestion[] = [
  { key: "$guid", value: "UUID v4", scope: "DYN" },
  { key: "$uuid", value: "UUID v4", scope: "DYN" },
  { key: "$timestamp", value: "Unix seconds", scope: "DYN" },
  { key: "$isoTimestamp", value: "ISO-8601 UTC", scope: "DYN" },
  { key: "$randomInt", value: "0..1000", scope: "DYN" },
  { key: "$randomEmail", value: "Random email", scope: "DYN" },
  { key: "$randomUserName", value: "Random username", scope: "DYN" },
  { key: "$randomFullName", value: "Random full name", scope: "DYN" },
  { key: "$randomAlphaNumeric", value: "Random char", scope: "DYN" },
];

export const TAURI_EVENTS = {
  WS_EVENT: "ws:event",
  SSE_EVENT: "sse:event",
  MCP_CALL: "mcp:call",
  RUNNER_PROGRESS: "runner:progress",
  MOCK_HIT: "mock:hit",
  SYNC_EVENT: "sync:event",
  TEAM_PRESENCE: "team:presence",
  STORE_CHANGED: "store:changed",
  OTA_PROGRESS: "ota:progress",
} as const;

export type FlowNodeKind =
  | "start"
  | "request"
  | "extract"
  | "condition"
  | "delay"
  | "output";

export type FlowSourcePort = "out" | "error" | "true" | "false";

export interface FlowViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface FlowExtractMapping {
  id: string;
  targetVar: string;
  expression: string;
}

export interface FlowNodeConfig {
  collectionId?: string | null;
  requestId?: string | null;
  inlineRequest?: RequestItem | null;
  overrideMethod?: HttpMethod | null;
  overrideUrl?: string | null;
  mappings?: FlowExtractMapping[];
  syncToEnv?: boolean;
  expression?: string | null;
  delayMs?: number | null;
  label?: string | null;
  logToConsole?: boolean;
}

export interface FlowNode {
  id: string;
  kind: FlowNodeKind;
  title: string;
  x: number;
  y: number;
  config: FlowNodeConfig;
}

export interface FlowEdge {
  id: string;
  sourceNodeId: string;
  sourcePort: FlowSourcePort;
  targetNodeId: string;
  targetPort: "in";
  label?: string | null;
}

export interface FlowDocument {
  id: string;
  workspaceId: string;
  name: string;
  viewport: FlowViewport;
  nodes: FlowNode[];
  edges: FlowEdge[];
  syncExtractedToEnv?: boolean;
  updatedAt: string;
}

export type FlowNodeRunStatus =
  | "idle"
  | "queued"
  | "running"
  | "success"
  | "error"
  | "skipped";

export interface FlowNodeRunState {
  status: FlowNodeRunStatus;
  response?: HttpResponse | null;
  durationMs?: number;
  extractedVars?: Record<string, string>;
  branchTaken?: "true" | "false";
  outputText?: string;
  error?: string | null;
}

export type FlowEdgeRunState =
  | "idle"
  | "streaming"
  | "pulsing"
  | "success"
  | "error"
  | "skipped";

export type TeamRole = "owner" | "editor" | "viewer";

export type TeamConnectionStatus =
  | "offline"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "unauthorized";

export interface TeamPresenceEntry {
  memberId: string;
  name: string;
  requestId?: string | null;
  field?: string | null;
}

export interface TeamSyncConflict {
  itemType: "collection" | "folder" | "request" | "environment";
  itemId: string;
  parentId?: string | null;
  collectionId?: string | null;
  clientBaseRevision: number;
  serverRevision: number;
  serverDeleted: boolean;
  serverPayload: Record<string, unknown>;
  localDeleted: boolean;
  localPayload?: Record<string, unknown> | null;
}

export interface TeamInviteSummary {
  id: string;
  role: TeamRole;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt?: string | null;
  usedBy?: string | null;
  revokedAt?: string | null;
  status: string;
}

export interface TeamMemberSummary {
  id: string;
  name: string;
  role: TeamRole;
  createdAt: string;
  revokedAt?: string | null;
}

export interface TeamSyncStatus {
  status: TeamConnectionStatus;
  provider?: "firebase" | "server" | null;
  inviteCode?: string | null;
  firebaseConfigured?: boolean;
  serverUrl: string;
  remoteWorkspaceId?: string | null;
  remoteWorkspaceName?: string | null;
  memberId?: string | null;
  memberName?: string | null;
  role?: TeamRole | null;
  lastSeq: number;
  outboxCount: number;
  conflicts: TeamSyncConflict[];
  presence: TeamPresenceEntry[];
}

export interface SyncEventPayload {
  workspaceId: string;
  status: TeamConnectionStatus;
  pushed: number;
  pulled: number;
  outboxCount: number;
  conflicts: TeamSyncConflict[];
}

export interface GoogleAuthUser {
  sub: string;
  email: string;
  name: string;
  picture?: string | null;
}

export interface GoogleAuthState {
  user: GoogleAuthUser | null;
  configured: boolean;
}
