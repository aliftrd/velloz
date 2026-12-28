use std::any::Any;
use std::sync::Mutex;
use velloz_core::mcpserver::McpServerManager;
use velloz_core::mockserver::MockServerManager;
use velloz_core::realtime::RealtimeManager;
use velloz_core::runner::CollectionRunner;
use velloz_core::storage::LocalStore;
use velloz_core::teamsync::coordinator::TeamSyncRuntime;

/// Shared application state managed by Tauri and injected into IPC commands.
pub struct AppState {
    pub store: Mutex<LocalStore>,
    pub runner: CollectionRunner,
    pub mocks: MockServerManager,
    pub realtime: RealtimeManager,
    pub mcp: McpServerManager,
    pub team_sync: TeamSyncRuntime,
    pub _store_watcher: Option<Box<dyn Any + Send + Sync>>,
}
