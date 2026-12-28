pub mod codegen;
pub mod gitfolder;
pub mod httpclient;
pub mod importer;
pub mod mcpserver;
pub mod mockserver;
pub mod models;
pub mod ota;
pub mod realtime;
pub mod runner;
pub mod scripting;
pub mod storage;
pub mod teamserver;
pub mod teamsync;
pub mod vars;

/// Tauri typed event channel names shared across backend & desktop shell.
pub mod events {
    pub const WS_EVENT: &str = "ws:event";
    pub const SSE_EVENT: &str = "sse:event";
    pub const MCP_CALL: &str = "mcp:call";
    pub const RUNNER_PROGRESS: &str = "runner:progress";
    pub const MOCK_HIT: &str = "mock:hit";
    pub const SYNC_EVENT: &str = "sync:event";
    pub const TEAM_PRESENCE: &str = "team:presence";
    pub const STORE_CHANGED: &str = "store:changed";
    pub const OTA_PROGRESS: &str = "ota:progress";
}
