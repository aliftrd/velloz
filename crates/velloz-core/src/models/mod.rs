use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum WorkspaceMode {
    #[default]
    Personal,
    Team,
    Git,
    Hybrid,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub id: String,
    pub name: String,
    pub mode: WorkspaceMode,
    pub active_environment_id: Option<String>,
    pub git_folder_path: Option<String>,
    pub remote_workspace_id: Option<String>,
    pub revision: u64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

impl Workspace {
    pub fn new(name: impl Into<String>) -> Self {
        let now = Utc::now();
        Self {
            id: Uuid::new_v4().to_string(),
            name: name.into(),
            mode: WorkspaceMode::Personal,
            active_environment_id: None,
            git_folder_path: None,
            remote_workspace_id: None,
            revision: 1,
            created_at: now,
            updated_at: now,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "UPPERCASE")]
pub enum HttpMethod {
    #[default]
    Get,
    Post,
    Put,
    Patch,
    Delete,
    Head,
    Options,
}

impl HttpMethod {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Get => "GET",
            Self::Post => "POST",
            Self::Put => "PUT",
            Self::Patch => "PATCH",
            Self::Delete => "DELETE",
            Self::Head => "HEAD",
            Self::Options => "OPTIONS",
        }
    }

    pub fn from_str_lossy(s: &str) -> Self {
        match s.trim().to_uppercase().as_str() {
            "POST" => Self::Post,
            "PUT" => Self::Put,
            "PATCH" => Self::Patch,
            "DELETE" => Self::Delete,
            "HEAD" => Self::Head,
            "OPTIONS" => Self::Options,
            _ => Self::Get,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct KeyValue {
    pub id: String,
    pub key: String,
    pub value: String,
    #[serde(default)]
    pub initial_value: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub is_file: bool,
    #[serde(default)]
    pub file_path: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum AuthConfig {
    #[default]
    Inherit,
    None,
    Bearer {
        #[serde(default)]
        token: String,
    },
    Basic {
        #[serde(default)]
        username: String,
        #[serde(default)]
        password: String,
    },
    ApiKey {
        #[serde(default)]
        key: String,
        #[serde(default)]
        value: String,
        #[serde(rename = "in", default)]
        location: ApiKeyLocation,
    },
    #[serde(rename_all = "camelCase")]
    OAuth2 {
        #[serde(default, alias = "grant_type")]
        grant_type: String,
        #[serde(default, alias = "token_url")]
        token_url: String,
        #[serde(default, alias = "auth_url")]
        auth_url: Option<String>,
        #[serde(default, alias = "client_id")]
        client_id: String,
        #[serde(default, alias = "client_secret")]
        client_secret: Option<String>,
        #[serde(default)]
        scope: Option<String>,
        #[serde(default, alias = "header_prefix")]
        header_prefix: Option<String>,
        #[serde(default, alias = "access_token")]
        access_token: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ApiKeyLocation {
    #[default]
    Header,
    Query,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(tag = "mode", rename_all = "lowercase")]
pub enum BodyConfig {
    #[default]
    None,
    Raw {
        #[serde(default)]
        language: String,
        #[serde(default)]
        content: String,
    },
    UrlEncoded {
        #[serde(default)]
        entries: Vec<KeyValue>,
    },
    FormData {
        #[serde(default)]
        entries: Vec<KeyValue>,
    },
    #[serde(rename_all = "camelCase")]
    Binary {
        #[serde(default, alias = "file_path")]
        file_path: String,
    },
    #[serde(rename_all = "camelCase")]
    Graphql {
        #[serde(default)]
        query: String,
        #[serde(default)]
        variables: String,
        #[serde(default, alias = "operation_name")]
        operation_name: Option<String>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RequestSettings {
    pub http_version: String,
    pub timeout_ms: u64,
    pub follow_redirects: bool,
    pub follow_original_http_method: bool,
    pub follow_authorization_header: bool,
    pub remove_referer_on_redirect: bool,
    pub max_redirects: u32,
    pub verify_ssl: bool,
    pub proxy_url: Option<String>,
    pub use_cookie_jar: bool,
}

impl Default for RequestSettings {
    fn default() -> Self {
        Self {
            http_version: "auto".to_string(),
            timeout_ms: 30_000,
            follow_redirects: true,
            follow_original_http_method: false,
            follow_authorization_header: false,
            remove_referer_on_redirect: false,
            max_redirects: 10,
            verify_ssl: true,
            proxy_url: None,
            use_cookie_jar: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedExample {
    pub id: String,
    pub name: String,
    pub status: u16,
    #[serde(default)]
    pub status_text: String,
    pub headers: Vec<KeyValue>,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestItem {
    pub id: String,
    pub name: String,
    #[serde(default = "default_protocol")]
    pub protocol: String,
    #[serde(default)]
    pub method: HttpMethod,
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub params: Vec<KeyValue>,
    #[serde(default)]
    pub headers: Vec<KeyValue>,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default)]
    pub body: BodyConfig,
    #[serde(default)]
    pub pre_request_script: String,
    #[serde(default)]
    pub test_script: String,
    #[serde(default)]
    pub settings: RequestSettings,
    #[serde(default)]
    pub examples: Vec<SavedExample>,
    #[serde(default = "default_revision")]
    pub revision: u64,
}

fn default_protocol() -> String {
    "http".to_string()
}

impl RequestItem {
    pub fn new(name: impl Into<String>, method: HttpMethod, url: impl Into<String>) -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            name: name.into(),
            protocol: "http".to_string(),
            method,
            url: url.into(),
            description: None,
            params: Vec::new(),
            headers: Vec::new(),
            auth: AuthConfig::Inherit,
            body: BodyConfig::None,
            pre_request_script: String::new(),
            test_script: String::new(),
            settings: RequestSettings::default(),
            examples: Vec::new(),
            revision: 1,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default)]
    pub pre_request_script: String,
    #[serde(default)]
    pub test_script: String,
    #[serde(default)]
    pub folders: Vec<Folder>,
    #[serde(default)]
    pub requests: Vec<RequestItem>,
    #[serde(default = "default_revision")]
    pub revision: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub auth: AuthConfig,
    #[serde(default)]
    pub variables: Vec<EnvVariable>,
    #[serde(default)]
    pub pre_request_script: String,
    #[serde(default)]
    pub test_script: String,
    #[serde(default)]
    pub folders: Vec<Folder>,
    #[serde(default)]
    pub requests: Vec<RequestItem>,
    #[serde(default = "default_revision")]
    pub revision: u64,
}

fn default_revision() -> u64 {
    1
}

impl Collection {
    pub fn new(workspace_id: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            workspace_id: workspace_id.into(),
            name: name.into(),
            description: None,
            auth: AuthConfig::None,
            variables: Vec::new(),
            pre_request_script: String::new(),
            test_script: String::new(),
            folders: Vec::new(),
            requests: Vec::new(),
            revision: 1,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnvVariable {
    pub id: String,
    pub key: String,
    #[serde(default)]
    pub initial_value: String,
    #[serde(default)]
    pub current_value: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub secret: bool,
}

impl EnvVariable {
    pub fn new(key: impl Into<String>, value: impl Into<String>) -> Self {
        let v = value.into();
        Self {
            id: Uuid::new_v4().to_string(),
            key: key.into(),
            initial_value: v.clone(),
            current_value: v,
            enabled: true,
            secret: false,
        }
    }

    pub fn effective_value(&self) -> &str {
        if !self.current_value.is_empty() {
            &self.current_value
        } else {
            &self.initial_value
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    #[serde(default)]
    pub variables: Vec<EnvVariable>,
    #[serde(default = "default_revision")]
    pub revision: u64,
}

impl Environment {
    pub fn new(workspace_id: impl Into<String>, name: impl Into<String>) -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            workspace_id: workspace_id.into(),
            name: name.into(),
            variables: Vec::new(),
            revision: 1,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CookieItem {
    pub id: String,
    pub domain: String,
    pub path: String,
    pub name: String,
    pub value: String,
    pub secure: bool,
    pub http_only: bool,
    pub expires: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResponseTiming {
    pub dns_ms: u64,
    pub tcp_ms: u64,
    pub tls_ms: u64,
    pub ttfb_ms: u64,
    pub download_ms: u64,
    pub total_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub name: String,
    pub passed: bool,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HttpResponse {
    pub status: u16,
    pub status_text: String,
    pub headers: Vec<KeyValue>,
    pub cookies: Vec<CookieItem>,
    pub body: String,
    pub is_binary: bool,
    pub size_bytes: usize,
    pub timing: ResponseTiming,
    pub tests: Vec<TestResult>,
    pub console_logs: Vec<String>,
    pub visualizer_html: Option<String>,
    #[serde(default)]
    pub resolved_url: String,
    #[serde(default)]
    pub resolved_method: String,
    #[serde(default)]
    pub content_type: String,
    #[serde(default)]
    pub env_updates: HashMap<String, Option<String>>,
    #[serde(default)]
    pub global_updates: HashMap<String, Option<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: String,
    pub workspace_id: String,
    pub method: HttpMethod,
    pub url: String,
    pub status: u16,
    pub duration_ms: u64,
    pub size_bytes: usize,
    pub timestamp: DateTime<Utc>,
    pub request: RequestItem,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MockServerConfig {
    pub id: String,
    pub workspace_id: String,
    pub collection_id: String,
    pub name: String,
    pub port: u16,
    pub delay_ms: u64,
    pub auto_start: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MockServerStatus {
    pub config: MockServerConfig,
    pub running: bool,
    pub base_url: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphQLField {
    pub name: String,
    pub description: Option<String>,
    #[serde(rename = "type")]
    pub field_type: String,
    pub args: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphQLTypeInfo {
    pub kind: String,
    pub name: String,
    pub description: Option<String>,
    pub fields: Vec<GraphQLField>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GraphQLIntrospectionResult {
    pub queries: Vec<GraphQLField>,
    pub mutations: Vec<GraphQLField>,
    pub subscriptions: Vec<GraphQLField>,
    pub types: Vec<GraphQLTypeInfo>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunnerItemResult {
    pub iteration: usize,
    pub request_id: String,
    pub request_name: String,
    pub method: String,
    pub url: String,
    pub status: u16,
    pub status_text: String,
    pub duration_ms: u64,
    pub size_bytes: usize,
    pub tests: Vec<TestResult>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunnerSummary {
    pub run_id: String,
    pub workspace_id: String,
    pub collection_id: String,
    pub collection_name: String,
    pub folder_id: Option<String>,
    pub iterations: usize,
    pub started_at: DateTime<Utc>,
    pub finished_at: DateTime<Utc>,
    pub duration_ms: u64,
    pub total_tests: usize,
    pub passed_tests: usize,
    pub failed_tests: usize,
    pub error_count: usize,
    pub cancelled: bool,
    pub results: Vec<RunnerItemResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SidebarView {
    Collections,
    Flows,
    Environments,
    Mocks,
    History,
    Runner,
    Mcp,
}

impl Default for SidebarView {
    fn default() -> Self {
        Self::Collections
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkbenchTab {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub entity_id: Option<String>,
    pub collection_id: Option<String>,
    pub folder_id: Option<String>,
    pub dirty: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WorkbenchSession {
    pub workspace_id: String,
    pub tabs: Vec<WorkbenchTab>,
    pub active_tab_id: Option<String>,
    pub active_sidebar_view: SidebarView,
    pub expanded_cols: Vec<String>,
    pub expanded_folders: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct McpSettings {
    pub enabled: bool,
    pub port: u16,
    pub auth_token: Option<String>,
    pub workspace_id: Option<String>,
    pub read_only: bool,
    pub dynamic_collection_tools: bool,
}

impl Default for McpSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            port: 3745,
            auth_token: None,
            workspace_id: None,
            read_only: false,
            dynamic_collection_tools: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowViewport {
    pub x: f64,
    pub y: f64,
    pub zoom: f64,
}

impl Default for FlowViewport {
    fn default() -> Self {
        Self {
            x: 0.0,
            y: 0.0,
            zoom: 1.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum FlowNodeKind {
    Start,
    #[default]
    Request,
    Extract,
    Condition,
    Delay,
    Output,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FlowExtractMapping {
    pub id: String,
    pub target_var: String,
    pub expression: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FlowNodeConfig {
    pub collection_id: Option<String>,
    pub request_id: Option<String>,
    pub inline_request: Option<RequestItem>,
    pub override_method: Option<HttpMethod>,
    pub override_url: Option<String>,
    pub mappings: Vec<FlowExtractMapping>,
    pub sync_to_env: bool,
    pub expression: Option<String>,
    pub delay_ms: Option<u64>,
    pub label: Option<String>,
    pub log_to_console: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FlowNode {
    pub id: String,
    pub kind: FlowNodeKind,
    pub title: String,
    pub x: f64,
    pub y: f64,
    pub config: FlowNodeConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct FlowEdge {
    pub id: String,
    pub source_node_id: String,
    pub source_port: String,
    pub target_node_id: String,
    pub target_port: String,
    pub label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowDocument {
    pub id: String,
    pub workspace_id: String,
    pub name: String,
    #[serde(default)]
    pub viewport: FlowViewport,
    #[serde(default)]
    pub nodes: Vec<FlowNode>,
    #[serde(default)]
    pub edges: Vec<FlowEdge>,
    #[serde(default)]
    pub sync_extracted_to_env: bool,
    #[serde(default)]
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub always_on_top: bool,
    pub default_timeout_ms: u64,
    pub ai_provider: String,
    pub ai_model: Option<String>,
    pub ota_channel: String,
    pub ota_manifest_url: Option<String>,
    pub extra: HashMap<String, serde_json::Value>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "light".to_string(),
            always_on_top: false,
            default_timeout_ms: 30_000,
            ai_provider: "smart_local".to_string(),
            ai_model: None,
            ota_channel: "stable".to_string(),
            ota_manifest_url: None,
            extra: HashMap::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_minimal_ts_request_without_settings_or_auth() {
        let raw = r#"{
            "id": "req-1",
            "name": "/api/v1/users",
            "method": "GET",
            "url": "https://httpbin.org/get?limit=20",
            "params": [],
            "headers": [],
            "body": { "mode": "none" },
            "preRequestScript": "",
            "testScript": ""
        }"#;

        let parsed: RequestItem = serde_json::from_str(raw).expect("minimal RequestItem must parse");
        assert_eq!(parsed.method, HttpMethod::Get);
        assert_eq!(parsed.settings.timeout_ms, 30_000);
        assert!(parsed.settings.follow_redirects);
        assert!(parsed.settings.verify_ssl);
        assert!(matches!(parsed.auth, AuthConfig::Inherit));
    }

    #[test]
    fn deserializes_minimal_ts_collection_and_folder() {
        let raw = r#"{
            "id": "col-1",
            "workspaceId": "ws-1",
            "name": "Main API Suite",
            "folders": [
                {
                    "id": "fld-1",
                    "name": "Users",
                    "folders": [],
                    "requests": [
                        {
                            "id": "req-1",
                            "name": "List Users",
                            "method": "GET",
                            "url": "https://httpbin.org/get"
                        }
                    ]
                }
            ],
            "requests": [],
            "revision": 1
        }"#;

        let col: Collection = serde_json::from_str(raw).expect("minimal Collection must parse");
        assert_eq!(col.folders.len(), 1);
        assert_eq!(col.folders[0].requests.len(), 1);
        assert_eq!(col.folders[0].requests[0].settings.timeout_ms, 30_000);
    }
}
