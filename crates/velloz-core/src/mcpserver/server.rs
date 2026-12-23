use crate::mcpserver::handler::{BUILTIN_TOOL_NAMES, McpCallLog, McpHandler};
use crate::models::McpSettings;
use crate::storage::LocalStore;
use anyhow::Result;
use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, StatusCode},
    routing::{get, post},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};
use tokio::sync::oneshot;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerStatus {
    pub running: bool,
    pub port: u16,
    pub http_url: String,
    pub sse_url: String,
    pub settings: McpSettings,
    pub exposed_tools: Vec<String>,
    pub error: Option<String>,
}

struct RunningMcp {
    port: u16,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

/// Manages Velloz's embedded local HTTP MCP Server with Bearer auth and live call logging.
#[derive(Clone)]
pub struct McpServerManager {
    store: LocalStore,
    on_call: Arc<dyn Fn(McpCallLog) + Send + Sync>,
    running: Arc<Mutex<Option<RunningMcp>>>,
}

impl McpServerManager {
    pub fn new<F>(store: LocalStore, on_call: F) -> Self
    where
        F: Fn(McpCallLog) + Send + Sync + 'static,
    {
        Self {
            store,
            on_call: Arc::new(on_call),
            running: Arc::new(Mutex::new(None)),
        }
    }

    pub fn status(&self) -> McpServerStatus {
        let settings = self.store.load_mcp_settings().unwrap_or_default();
        let guard = self.running.lock().unwrap();
        let (running, port) = match guard.as_ref() {
            Some(r) => (true, r.port),
            None => (false, settings.port),
        };
        McpServerStatus {
            running,
            port,
            http_url: format!("http://127.0.0.1:{port}/mcp"),
            sse_url: format!("http://127.0.0.1:{port}/sse"),
            settings,
            exposed_tools: BUILTIN_TOOL_NAMES.iter().map(|s| (*s).to_string()).collect(),
            error: None,
        }
    }

    pub async fn start(&self, mut cfg: McpSettings) -> Result<McpServerStatus> {
        cfg.enabled = true;
        if cfg.port == 0 {
            cfg.port = 3745;
        }
        self.stop_listener();

        let listener = tokio::net::TcpListener::bind(("127.0.0.1", cfg.port)).await?;
        let bound_port = listener.local_addr()?.port();
        cfg.port = bound_port;
        self.store.save_mcp_settings(&cfg)?;

        let logger = self.on_call.clone();
        let handler = McpHandler::new(self.store.clone(), cfg.read_only)
            .with_call_logger(move |log| logger(log));
        let router = build_mcp_router(handler, cfg.auth_token.clone());

        let (tx, rx) = oneshot::channel::<()>();
        tokio::spawn(async move {
            let _ = axum::serve(listener, router)
                .with_graceful_shutdown(async move {
                    let _ = rx.await;
                })
                .await;
        });

        *self.running.lock().unwrap() = Some(RunningMcp {
            port: bound_port,
            shutdown_tx: Some(tx),
        });

        Ok(self.status())
    }

    pub fn stop(&self) -> Result<McpServerStatus> {
        let mut cfg = self.store.load_mcp_settings().unwrap_or_default();
        cfg.enabled = false;
        self.store.save_mcp_settings(&cfg)?;
        self.stop_listener();
        Ok(self.status())
    }

    fn stop_listener(&self) {
        if let Some(mut rm) = self.running.lock().unwrap().take() {
            if let Some(tx) = rm.shutdown_tx.take() {
                let _ = tx.send(());
            }
        }
    }
}

#[derive(Clone)]
struct McpHttpState {
    handler: Arc<McpHandler>,
    auth_token: Option<String>,
}

/// Builds the embedded Axum router exposing `/health` and Streamable HTTP `/mcp`.
pub fn build_mcp_router(handler: McpHandler, auth_token: Option<String>) -> Router {
    let state = McpHttpState {
        handler: Arc::new(handler),
        auth_token: auth_token.filter(|t| !t.trim().is_empty()),
    };
    Router::new()
        .route("/health", get(handle_health))
        .route("/mcp", post(handle_mcp_http))
        .with_state(state)
}

async fn handle_health() -> Json<Value> {
    Json(json!({ "status": "ok", "server": "velloz-mcp" }))
}

async fn handle_mcp_http(
    State(state): State<McpHttpState>,
    headers: HeaderMap,
    Json(payload): Json<Value>,
) -> (StatusCode, Json<Value>) {
    if let Some(expected) = &state.auth_token {
        let provided = headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|s| s.strip_prefix("Bearer "))
            .unwrap_or_default();
        if provided != expected {
            return (
                StatusCode::UNAUTHORIZED,
                Json(json!({ "error": "Invalid or missing Bearer token" })),
            );
        }
    }
    let resp = state
        .handler
        .handle_jsonrpc_with_transport(payload, "http")
        .await;
    (StatusCode::OK, Json(resp))
}
