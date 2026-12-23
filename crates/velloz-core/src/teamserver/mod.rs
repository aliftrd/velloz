use anyhow::Result;
use axum::{
    Json, Router,
    extract::State,
    http::StatusCode,
    routing::{get, post},
};
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TeamRole {
    Owner,
    Editor,
    Viewer,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalTeamServerStatus {
    pub running: bool,
    pub port: u16,
    pub listen_url: String,
    pub lan_urls: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamUser {
    pub id: String,
    pub name: String,
    pub email: String,
    pub token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedTeamWorkspace {
    pub id: String,
    pub name: String,
    pub invite_code: String,
    pub revision: u64,
    pub members: HashMap<String, TeamRole>,
}

#[derive(Default)]
struct TeamState {
    users_by_email: HashMap<String, (TeamUser, String)>,
    workspaces: HashMap<String, SharedTeamWorkspace>,
}

/// Generates a Velloz team invite code in `VZ-XXXX-XXXX` format.
pub fn generate_invite_code() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut rng = rand::rng();
    let mut seg = || -> String {
        (0..4)
            .map(|_| ALPHABET[rng.random_range(0..ALPHABET.len())] as char)
            .collect()
    };
    format!("VZ-{}-{}", seg(), seg())
}

/// Builds the Axum router for the standalone or embedded Velloz Team Server.
pub fn build_team_server_router() -> Router {
    let state = Arc::new(Mutex::new(TeamState::default()));
    Router::new()
        .route("/health", get(health))
        .route("/api/health", get(health))
        .route("/api/auth/register", post(register_user))
        .route("/api/auth/login", post(login_user))
        .route("/api/workspaces", post(create_workspace))
        .route("/api/workspaces/join", post(join_workspace))
        .with_state(state)
}

async fn health() -> Json<Value> {
    Json(json!({
        "service": "velloz-server",
        "version": env!("CARGO_PKG_VERSION"),
        "status": "ok"
    }))
}

#[derive(Deserialize)]
struct AuthPayload {
    name: Option<String>,
    email: String,
    password: String,
}

async fn register_user(
    State(state): State<Arc<Mutex<TeamState>>>,
    Json(body): Json<AuthPayload>,
) -> (StatusCode, Json<Value>) {
    let mut guard = state.lock().unwrap();
    let email = body.email.trim().to_lowercase();
    if guard.users_by_email.contains_key(&email) {
        return (
            StatusCode::CONFLICT,
            Json(json!({ "error": "Email already registered" })),
        );
    }
    let user = TeamUser {
        id: Uuid::new_v4().to_string(),
        name: body.name.unwrap_or_else(|| email.clone()),
        email: email.clone(),
        token: format!("vzt_{}", Uuid::new_v4().simple()),
    };
    guard.users_by_email.insert(email, (user.clone(), body.password));
    (StatusCode::CREATED, Json(json!({ "user": user, "token": user.token })))
}

async fn login_user(
    State(state): State<Arc<Mutex<TeamState>>>,
    Json(body): Json<AuthPayload>,
) -> (StatusCode, Json<Value>) {
    let guard = state.lock().unwrap();
    let email = body.email.trim().to_lowercase();
    match guard.users_by_email.get(&email) {
        Some((user, pass)) if *pass == body.password => (
            StatusCode::OK,
            Json(json!({ "user": user, "token": user.token })),
        ),
        _ => (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "Invalid email or password" })),
        ),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateWorkspacePayload {
    name: String,
    owner_id: String,
}

async fn create_workspace(
    State(state): State<Arc<Mutex<TeamState>>>,
    Json(body): Json<CreateWorkspacePayload>,
) -> (StatusCode, Json<Value>) {
    let mut guard = state.lock().unwrap();
    let mut members = HashMap::new();
    members.insert(body.owner_id, TeamRole::Owner);
    let ws = SharedTeamWorkspace {
        id: Uuid::new_v4().to_string(),
        name: body.name,
        invite_code: generate_invite_code(),
        revision: 1,
        members,
    };
    guard.workspaces.insert(ws.id.clone(), ws.clone());
    (StatusCode::CREATED, Json(serde_json::to_value(ws).unwrap()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JoinWorkspacePayload {
    invite_code: String,
    user_id: String,
}

async fn join_workspace(
    State(state): State<Arc<Mutex<TeamState>>>,
    Json(body): Json<JoinWorkspacePayload>,
) -> (StatusCode, Json<Value>) {
    let mut guard = state.lock().unwrap();
    let target_code = body.invite_code.trim().to_uppercase();
    if let Some(ws) = guard
        .workspaces
        .values_mut()
        .find(|w| w.invite_code == target_code)
    {
        ws.members.entry(body.user_id).or_insert(TeamRole::Editor);
        return (StatusCode::OK, Json(serde_json::to_value(ws).unwrap()));
    }
    (
        StatusCode::NOT_FOUND,
        Json(json!({ "error": "Invite code not found" })),
    )
}

struct RunningTeamServer {
    port: u16,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

/// Manages an embedded Team Collaboration Server running directly inside the Velloz desktop app.
#[derive(Clone, Default)]
pub struct TeamServerManager {
    running: Arc<Mutex<Option<RunningTeamServer>>>,
}

impl TeamServerManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn status(&self) -> LocalTeamServerStatus {
        let guard = self.running.lock().unwrap();
        match guard.as_ref() {
            Some(r) => LocalTeamServerStatus {
                running: true,
                port: r.port,
                listen_url: format!("http://127.0.0.1:{}", r.port),
                lan_urls: vec![format!("http://127.0.0.1:{}", r.port)],
            },
            None => LocalTeamServerStatus {
                running: false,
                port: 3746,
                listen_url: String::new(),
                lan_urls: vec![],
            },
        }
    }

    pub async fn start(&self, port: u16) -> Result<LocalTeamServerStatus> {
        self.stop();
        let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
        let bound_port = listener.local_addr()?.port();
        let (tx, rx) = oneshot::channel::<()>();

        tokio::spawn(async move {
            let _ = axum::serve(listener, build_team_server_router())
                .with_graceful_shutdown(async move {
                    let _ = rx.await;
                })
                .await;
        });

        *self.running.lock().unwrap() = Some(RunningTeamServer {
            port: bound_port,
            shutdown_tx: Some(tx),
        });
        Ok(self.status())
    }

    pub fn stop(&self) -> LocalTeamServerStatus {
        if let Some(mut srv) = self.running.lock().unwrap().take() {
            if let Some(tx) = srv.shutdown_tx.take() {
                let _ = tx.send(());
            }
        }
        self.status()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_valid_invite_code_format() {
        let code = generate_invite_code();
        assert!(code.starts_with("VZ-"));
        assert_eq!(code.len(), 12);
    }
}
