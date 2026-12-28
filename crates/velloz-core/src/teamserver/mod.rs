use anyhow::{Context, Result};
use axum::{
    Json, Router,
    extract::{ConnectInfo, Path, State},
    http::{HeaderMap, StatusCode, header},
    routing::{delete, get, post},
};
use chrono::{DateTime, Duration, Utc};
use rand::Rng;
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, SocketAddr};
use std::path::Path as FsPath;
use std::sync::{Arc, Mutex};
use std::time::Instant;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TeamRole {
    Owner,
    Editor,
    Viewer,
}

impl TeamRole {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Editor => "editor",
            Self::Viewer => "viewer",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "owner" => Self::Owner,
            "editor" => Self::Editor,
            _ => Self::Viewer,
        }
    }

    pub fn can_write(&self) -> bool {
        matches!(self, Self::Owner | Self::Editor)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamMember {
    pub id: String,
    pub name: String,
    pub role: TeamRole,
    pub created_at: String,
    pub revoked_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamWorkspace {
    pub id: String,
    pub name: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InviteSummary {
    pub id: String,
    pub role: TeamRole,
    pub created_by: String,
    pub created_at: String,
    pub expires_at: String,
    pub used_at: Option<String>,
    pub used_by: Option<String>,
    pub revoked_at: Option<String>,
    pub status: String,
}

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

pub fn generate_device_token() -> String {
    format!("vzt_{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple())
}

pub fn hash_secret(raw: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(raw.as_bytes());
    hex::encode(hasher.finalize())
}

fn now_iso() -> String {
    Utc::now().to_rfc3339()
}

#[derive(Clone)]
pub struct TeamDb {
    conn: Arc<Mutex<Connection>>,
}

impl TeamDb {
    pub fn open(path: &FsPath) -> Result<Self> {
        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)?;
            }
        }
        let conn = Connection::open(path).with_context(|| format!("open sqlite {}", path.display()))?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory().context("open in-memory sqlite")?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn conn(&self) -> Arc<Mutex<Connection>> {
        self.conn.clone()
    }

    fn init_schema(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA journal_mode = WAL;
             PRAGMA busy_timeout = 5000;
             CREATE TABLE IF NOT EXISTS workspace (
                 id TEXT PRIMARY KEY,
                 name TEXT NOT NULL,
                 created_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS setup_codes (
                 code_hash TEXT PRIMARY KEY,
                 created_at TEXT NOT NULL,
                 used_at TEXT
             );
             CREATE TABLE IF NOT EXISTS members (
                 id TEXT PRIMARY KEY,
                 name TEXT NOT NULL,
                 role TEXT NOT NULL,
                 created_at TEXT NOT NULL,
                 revoked_at TEXT
             );
             CREATE TABLE IF NOT EXISTS tokens (
                 token_hash TEXT PRIMARY KEY,
                 member_id TEXT NOT NULL REFERENCES members(id),
                 created_at TEXT NOT NULL,
                 revoked_at TEXT
             );
             CREATE TABLE IF NOT EXISTS invites (
                 id TEXT PRIMARY KEY,
                 code_hash TEXT NOT NULL UNIQUE,
                 role TEXT NOT NULL,
                 created_by TEXT NOT NULL REFERENCES members(id),
                 created_at TEXT NOT NULL,
                 expires_at TEXT NOT NULL,
                 used_at TEXT,
                 used_by TEXT,
                 revoked_at TEXT
             );",
        )?;
        Ok(())
    }

    pub fn has_owner(&self) -> Result<bool> {
        let conn = self.conn.lock().unwrap();
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM members WHERE role = 'owner' AND revoked_at IS NULL",
            [],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    /// Generates and stores a one-time setup code hash if no active owner or unused code exists.
    pub fn ensure_setup_code(&self, force_reset: bool) -> Result<Option<String>> {
        let conn = self.conn.lock().unwrap();
        let owner_count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM members WHERE role = 'owner' AND revoked_at IS NULL",
            [],
            |r| r.get(0),
        )?;
        if owner_count > 0 {
            return Ok(None);
        }
        if !force_reset {
            let unused: i64 = conn.query_row(
                "SELECT COUNT(*) FROM setup_codes WHERE used_at IS NULL",
                [],
                |r| r.get(0),
            )?;
            if unused > 0 {
                return Ok(None);
            }
        } else {
            conn.execute("DELETE FROM setup_codes WHERE used_at IS NULL", [])?;
        }
        let code = generate_invite_code();
        conn.execute(
            "INSERT INTO setup_codes (code_hash, created_at, used_at) VALUES (?1, ?2, NULL)",
            params![hash_secret(&code), now_iso()],
        )?;
        Ok(Some(code))
    }

    pub fn current_workspace(&self) -> Result<Option<TeamWorkspace>> {
        let conn = self.conn.lock().unwrap();
        let row = conn
            .query_row(
                "SELECT id, name, created_at FROM workspace LIMIT 1",
                [],
                |r| {
                    Ok(TeamWorkspace {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        created_at: r.get(2)?,
                    })
                },
            )
            .optional()?;
        Ok(row)
    }

    pub fn authenticate_token(&self, raw_token: &str) -> Result<Option<TeamMember>> {
        let token_hash = hash_secret(raw_token.trim());
        let conn = self.conn.lock().unwrap();
        let member = conn
            .query_row(
                "SELECT m.id, m.name, m.role, m.created_at, m.revoked_at
                 FROM tokens t
                 JOIN members m ON m.id = t.member_id
                 WHERE t.token_hash = ?1 AND t.revoked_at IS NULL AND m.revoked_at IS NULL",
                params![token_hash],
                |r| {
                    let role: String = r.get(2)?;
                    Ok(TeamMember {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        role: TeamRole::from_db(&role),
                        created_at: r.get(3)?,
                        revoked_at: r.get(4)?,
                    })
                },
            )
            .optional()?;
        Ok(member)
    }
}

struct RateLimiter {
    max_requests: usize,
    window: std::time::Duration,
    hits: Mutex<HashMap<IpAddr, VecDeque<Instant>>>,
}

impl RateLimiter {
    fn new(max_requests: usize, window_secs: u64) -> Self {
        Self {
            max_requests,
            window: std::time::Duration::from_secs(window_secs),
            hits: Mutex::new(HashMap::new()),
        }
    }

    fn allow(&self, ip: IpAddr) -> bool {
        let now = Instant::now();
        let mut guard = self.hits.lock().unwrap();
        let queue = guard.entry(ip).or_default();
        while queue
            .front()
            .is_some_and(|t| now.duration_since(*t) > self.window)
        {
            queue.pop_front();
        }
        if queue.len() >= self.max_requests {
            return false;
        }
        queue.push_back(now);
        true
    }
}

#[derive(Clone)]
pub struct TeamServerState {
    pub db: TeamDb,
    rate_limiter: Arc<RateLimiter>,
}

impl TeamServerState {
    pub fn new(db: TeamDb) -> Self {
        Self {
            db,
            rate_limiter: Arc::new(RateLimiter::new(10, 60)),
        }
    }
}

pub fn build_team_server_router(db: TeamDb) -> Router {
    let state = TeamServerState::new(db);
    Router::new()
        .route("/health", get(health))
        .route("/api/health", get(health))
        .route("/api/setup", post(setup_owner))
        .route("/api/join", post(join_with_invite))
        .route("/api/me", get(get_me))
        .route("/api/invites", get(list_invites).post(create_invite))
        .route("/api/invites/{id}", delete(revoke_invite))
        .route("/api/members", get(list_members))
        .route("/api/members/{id}", delete(revoke_member))
        .with_state(state)
}

fn err_resp(status: StatusCode, msg: &str) -> (StatusCode, Json<Value>) {
    (status, Json(json!({ "error": msg })))
}

fn extract_bearer_token(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    raw.strip_prefix("Bearer ")
        .or_else(|| raw.strip_prefix("bearer "))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
}

fn require_auth(
    state: &TeamServerState,
    headers: &HeaderMap,
) -> Result<TeamMember, (StatusCode, Json<Value>)> {
    let token = extract_bearer_token(headers)
        .ok_or_else(|| err_resp(StatusCode::UNAUTHORIZED, "Missing device token"))?;
    state
        .db
        .authenticate_token(&token)
        .map_err(|_| err_resp(StatusCode::INTERNAL_SERVER_ERROR, "Auth lookup failed"))?
        .ok_or_else(|| err_resp(StatusCode::UNAUTHORIZED, "Invalid or revoked device token"))
}

fn require_owner(
    state: &TeamServerState,
    headers: &HeaderMap,
) -> Result<TeamMember, (StatusCode, Json<Value>)> {
    let member = require_auth(state, headers)?;
    if member.role != TeamRole::Owner {
        return Err(err_resp(StatusCode::FORBIDDEN, "Owner role required"));
    }
    Ok(member)
}

fn peer_ip(connect_info: ConnectInfo<SocketAddr>) -> IpAddr {
    connect_info.0.ip()
}

async fn health(State(state): State<TeamServerState>) -> Json<Value> {
    let initialized = state.db.has_owner().unwrap_or(false);
    Json(json!({
        "service": "velloz-server",
        "version": env!("CARGO_PKG_VERSION"),
        "status": "ok",
        "initialized": initialized
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SetupPayload {
    setup_code: String,
    name: String,
    workspace_name: Option<String>,
}

async fn setup_owner(
    State(state): State<TeamServerState>,
    connect_info: ConnectInfo<SocketAddr>,
    Json(body): Json<SetupPayload>,
) -> (StatusCode, Json<Value>) {
    if !state.rate_limiter.allow(peer_ip(connect_info)) {
        return err_resp(StatusCode::TOO_MANY_REQUESTS, "Too many setup attempts");
    }
    let name = body.name.trim();
    if name.is_empty() {
        return err_resp(StatusCode::BAD_REQUEST, "Name is required");
    }
    let code_hash = hash_secret(&body.setup_code.trim().to_uppercase());
    let ws_name = body
        .workspace_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Team Workspace")
        .to_string();

    let result: Result<(TeamWorkspace, TeamMember, String), (StatusCode, String)> = (|| {
        let mut conn = state.db.conn.lock().unwrap();
        let tx = conn
            .transaction()
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        let owner_exists: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM members WHERE role = 'owner' AND revoked_at IS NULL",
                [],
                |r| r.get(0),
            )
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        if owner_exists > 0 {
            return Err((StatusCode::CONFLICT, "Server is already initialized".into()));
        }
        let now = now_iso();
        let updated = tx
            .execute(
                "UPDATE setup_codes SET used_at = ?1 WHERE code_hash = ?2 AND used_at IS NULL",
                params![now, code_hash],
            )
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        if updated == 0 {
            return Err((
                StatusCode::UNAUTHORIZED,
                "Invalid or already used setup code".into(),
            ));
        }

        let ws = TeamWorkspace {
            id: Uuid::new_v4().to_string(),
            name: ws_name,
            created_at: now.clone(),
        };
        tx.execute(
            "INSERT INTO workspace (id, name, created_at) VALUES (?1, ?2, ?3)",
            params![ws.id, ws.name, ws.created_at],
        )
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

        let member = TeamMember {
            id: Uuid::new_v4().to_string(),
            name: name.to_string(),
            role: TeamRole::Owner,
            created_at: now.clone(),
            revoked_at: None,
        };
        tx.execute(
            "INSERT INTO members (id, name, role, created_at, revoked_at) VALUES (?1, ?2, ?3, ?4, NULL)",
            params![member.id, member.name, member.role.as_str(), member.created_at],
        )
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

        let token = generate_device_token();
        tx.execute(
            "INSERT INTO tokens (token_hash, member_id, created_at, revoked_at) VALUES (?1, ?2, ?3, NULL)",
            params![hash_secret(&token), member.id, now],
        )
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

        tx.commit()
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        Ok((ws, member, token))
    })();

    match result {
        Ok((workspace, member, token)) => (
            StatusCode::CREATED,
            Json(json!({ "workspace": workspace, "member": member, "token": token })),
        ),
        Err((status, msg)) => err_resp(status, &msg),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct JoinPayload {
    invite_code: String,
    name: String,
}

async fn join_with_invite(
    State(state): State<TeamServerState>,
    connect_info: ConnectInfo<SocketAddr>,
    Json(body): Json<JoinPayload>,
) -> (StatusCode, Json<Value>) {
    if !state.rate_limiter.allow(peer_ip(connect_info)) {
        return err_resp(StatusCode::TOO_MANY_REQUESTS, "Too many join attempts");
    }
    let name = body.name.trim();
    if name.is_empty() {
        return err_resp(StatusCode::BAD_REQUEST, "Name is required");
    }
    let code_hash = hash_secret(&body.invite_code.trim().to_uppercase());

    let result: Result<(TeamWorkspace, TeamMember, String), (StatusCode, String)> = (|| {
        let mut conn = state.db.conn.lock().unwrap();
        let tx = conn
            .transaction()
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

        let row: Option<(String, String, String, Option<String>, Option<String>)> = tx
            .query_row(
                "SELECT id, role, expires_at, used_at, revoked_at FROM invites WHERE code_hash = ?1",
                params![code_hash],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

        let Some((invite_id, role_str, expires_at, used_at, revoked_at)) = row else {
            return Err((StatusCode::NOT_FOUND, "Invite code not found".into()));
        };
        if revoked_at.is_some() {
            return Err((StatusCode::GONE, "Invite code has been revoked".into()));
        }
        if used_at.is_some() {
            return Err((StatusCode::CONFLICT, "Invite code already used".into()));
        }
        let exp = DateTime::parse_from_rfc3339(&expires_at)
            .map(|d| d.with_timezone(&Utc))
            .unwrap_or_else(|_| Utc::now() - Duration::seconds(1));
        if exp <= Utc::now() {
            return Err((StatusCode::GONE, "Invite code has expired".into()));
        }

        let ws = tx
            .query_row("SELECT id, name, created_at FROM workspace LIMIT 1", [], |r| {
                Ok(TeamWorkspace {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    created_at: r.get(2)?,
                })
            })
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

        let now = now_iso();
        let member = TeamMember {
            id: Uuid::new_v4().to_string(),
            name: name.to_string(),
            role: TeamRole::from_db(&role_str),
            created_at: now.clone(),
            revoked_at: None,
        };
        tx.execute(
            "INSERT INTO members (id, name, role, created_at, revoked_at) VALUES (?1, ?2, ?3, ?4, NULL)",
            params![member.id, member.name, member.role.as_str(), member.created_at],
        )
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

        tx.execute(
            "UPDATE invites SET used_at = ?1, used_by = ?2 WHERE id = ?3",
            params![now, member.id, invite_id],
        )
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

        let token = generate_device_token();
        tx.execute(
            "INSERT INTO tokens (token_hash, member_id, created_at, revoked_at) VALUES (?1, ?2, ?3, NULL)",
            params![hash_secret(&token), member.id, now],
        )
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

        tx.commit()
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;
        Ok((ws, member, token))
    })();

    match result {
        Ok((workspace, member, token)) => (
            StatusCode::OK,
            Json(json!({ "workspace": workspace, "member": member, "token": token })),
        ),
        Err((status, msg)) => err_resp(status, &msg),
    }
}

async fn get_me(
    State(state): State<TeamServerState>,
    headers: HeaderMap,
) -> (StatusCode, Json<Value>) {
    let member = match require_auth(&state, &headers) {
        Ok(m) => m,
        Err(e) => return e,
    };
    let workspace = match state.db.current_workspace() {
        Ok(ws) => ws,
        Err(e) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    };
    (
        StatusCode::OK,
        Json(json!({ "member": member, "workspace": workspace })),
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateInvitePayload {
    role: TeamRole,
    expires_in_days: Option<i64>,
}

async fn create_invite(
    State(state): State<TeamServerState>,
    headers: HeaderMap,
    Json(body): Json<CreateInvitePayload>,
) -> (StatusCode, Json<Value>) {
    let owner = match require_owner(&state, &headers) {
        Ok(m) => m,
        Err(e) => return e,
    };
    if body.role == TeamRole::Owner {
        return err_resp(StatusCode::BAD_REQUEST, "Invite role must be editor or viewer");
    }
    let days = body.expires_in_days.unwrap_or(7).clamp(1, 365);
    let now = Utc::now();
    let expires_at = (now + Duration::days(days)).to_rfc3339();
    let id = Uuid::new_v4().to_string();
    let code = generate_invite_code();
    let created_at = now.to_rfc3339();

    let res = state.db.conn.lock().unwrap().execute(
        "INSERT INTO invites (id, code_hash, role, created_by, created_at, expires_at, used_at, used_by, revoked_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, NULL, NULL, NULL)",
        params![id, hash_secret(&code), body.role.as_str(), owner.id, created_at, expires_at],
    );
    if let Err(e) = res {
        return err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string());
    }
    (
        StatusCode::CREATED,
        Json(json!({
            "id": id,
            "code": code,
            "role": body.role,
            "createdAt": created_at,
            "expiresAt": expires_at
        })),
    )
}

async fn list_invites(
    State(state): State<TeamServerState>,
    headers: HeaderMap,
) -> (StatusCode, Json<Value>) {
    if let Err(e) = require_owner(&state, &headers) {
        return e;
    }
    let conn = state.db.conn.lock().unwrap();
    let mut stmt = match conn.prepare(
        "SELECT id, role, created_by, created_at, expires_at, used_at, used_by, revoked_at
         FROM invites ORDER BY created_at DESC",
    ) {
        Ok(s) => s,
        Err(e) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    };
    let now = Utc::now();
    let rows = stmt
        .query_map([], |r| {
            let role_s: String = r.get(1)?;
            let expires_at: String = r.get(4)?;
            let used_at: Option<String> = r.get(5)?;
            let revoked_at: Option<String> = r.get(7)?;
            let expired = DateTime::parse_from_rfc3339(&expires_at)
                .map(|d| d.with_timezone(&Utc) <= now)
                .unwrap_or(true);
            let status = if revoked_at.is_some() {
                "revoked"
            } else if used_at.is_some() {
                "used"
            } else if expired {
                "expired"
            } else {
                "active"
            };
            Ok(InviteSummary {
                id: r.get(0)?,
                role: TeamRole::from_db(&role_s),
                created_by: r.get(2)?,
                created_at: r.get(3)?,
                expires_at,
                used_at,
                used_by: r.get(6)?,
                revoked_at,
                status: status.to_string(),
            })
        })
        .and_then(|iter| iter.collect::<rusqlite::Result<Vec<_>>>());

    match rows {
        Ok(list) => (StatusCode::OK, Json(serde_json::to_value(list).unwrap())),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    }
}

async fn revoke_invite(
    State(state): State<TeamServerState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> (StatusCode, Json<Value>) {
    if let Err(e) = require_owner(&state, &headers) {
        return e;
    }
    let updated = state.db.conn.lock().unwrap().execute(
        "UPDATE invites SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL",
        params![now_iso(), id],
    );
    match updated {
        Ok(0) => err_resp(StatusCode::NOT_FOUND, "Invite not found or already revoked"),
        Ok(_) => (StatusCode::OK, Json(json!({ "revoked": true, "id": id }))),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    }
}

async fn list_members(
    State(state): State<TeamServerState>,
    headers: HeaderMap,
) -> (StatusCode, Json<Value>) {
    if let Err(e) = require_auth(&state, &headers) {
        return e;
    }
    let conn = state.db.conn.lock().unwrap();
    let mut stmt = match conn.prepare(
        "SELECT id, name, role, created_at, revoked_at FROM members ORDER BY created_at ASC",
    ) {
        Ok(s) => s,
        Err(e) => return err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    };
    let rows = stmt
        .query_map([], |r| {
            let role_s: String = r.get(2)?;
            Ok(TeamMember {
                id: r.get(0)?,
                name: r.get(1)?,
                role: TeamRole::from_db(&role_s),
                created_at: r.get(3)?,
                revoked_at: r.get(4)?,
            })
        })
        .and_then(|iter| iter.collect::<rusqlite::Result<Vec<_>>>());
    match rows {
        Ok(list) => (StatusCode::OK, Json(serde_json::to_value(list).unwrap())),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    }
}

async fn revoke_member(
    State(state): State<TeamServerState>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> (StatusCode, Json<Value>) {
    let owner = match require_owner(&state, &headers) {
        Ok(m) => m,
        Err(e) => return e,
    };
    if id == owner.id {
        return err_resp(StatusCode::BAD_REQUEST, "Owner cannot revoke themselves");
    }
    let now = now_iso();
    let res: Result<usize, rusqlite::Error> = (|| {
        let mut conn = state.db.conn.lock().unwrap();
        let tx = conn.transaction()?;
        let updated = tx.execute(
            "UPDATE members SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL",
            params![now, id],
        )?;
        tx.execute(
            "UPDATE tokens SET revoked_at = ?1 WHERE member_id = ?2 AND revoked_at IS NULL",
            params![now, id],
        )?;
        tx.commit()?;
        Ok(updated)
    })();
    match res {
        Ok(0) => err_resp(StatusCode::NOT_FOUND, "Member not found or already revoked"),
        Ok(_) => (StatusCode::OK, Json(json!({ "revoked": true, "id": id }))),
        Err(e) => err_resp(StatusCode::INTERNAL_SERVER_ERROR, &e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn spawn_test_server(db: TeamDb) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let app = build_team_server_router(db);
        tokio::spawn(async move {
            let _ = axum::serve(
                listener,
                app.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .await;
        });
        format!("http://{addr}")
    }

    #[test]
    fn generates_valid_invite_code_format() {
        let code = generate_invite_code();
        assert!(code.starts_with("VZ-"));
        assert_eq!(code.len(), 12);
    }

    #[tokio::test]
    async fn setup_invites_join_roles_revocation_and_hashed_tokens() {
        let db = TeamDb::open_in_memory().unwrap();
        let setup_code = db.ensure_setup_code(false).unwrap().unwrap();
        assert!(db.ensure_setup_code(false).unwrap().is_none());

        let base = spawn_test_server(db.clone()).await;
        let client = reqwest::Client::new();

        // Reject invalid setup code
        let bad_setup = client
            .post(format!("{base}/api/setup"))
            .json(&json!({ "setupCode": "VZ-0000-0000", "name": "Bad" }))
            .send()
            .await
            .unwrap();
        assert_eq!(bad_setup.status(), 401);

        // Setup owner once
        let owner_res = client
            .post(format!("{base}/api/setup"))
            .json(&json!({ "setupCode": setup_code, "name": "Alice", "workspaceName": "Office" }))
            .send()
            .await
            .unwrap();
        assert_eq!(owner_res.status(), 201);
        let owner_body: Value = owner_res.json().await.unwrap();
        let owner_token = owner_body["token"].as_str().unwrap().to_string();
        assert_eq!(owner_body["member"]["role"], "owner");

        // Token is stored hashed, never plaintext
        let stored_hashes: Vec<String> = db
            .conn()
            .lock()
            .unwrap()
            .prepare("SELECT token_hash FROM tokens")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert!(!stored_hashes.contains(&owner_token));
        assert!(stored_hashes.contains(&hash_secret(&owner_token)));

        // Reusing setup code fails
        let reuse_setup = client
            .post(format!("{base}/api/setup"))
            .json(&json!({ "setupCode": setup_code, "name": "Eve" }))
            .send()
            .await
            .unwrap();
        assert_eq!(reuse_setup.status(), 409);

        // Owner creates editor & viewer invites
        let editor_inv: Value = client
            .post(format!("{base}/api/invites"))
            .bearer_auth(&owner_token)
            .json(&json!({ "role": "editor" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let editor_code = editor_inv["code"].as_str().unwrap().to_string();

        // Owner invites cannot create another owner
        let bad_role = client
            .post(format!("{base}/api/invites"))
            .bearer_auth(&owner_token)
            .json(&json!({ "role": "owner" }))
            .send()
            .await
            .unwrap();
        assert_eq!(bad_role.status(), 400);

        // Join with valid invite (sending spoofed role/memberId in body is ignored)
        let join_res = client
            .post(format!("{base}/api/join"))
            .json(&json!({ "inviteCode": editor_code, "name": "Bob", "role": "owner", "memberId": "fake" }))
            .send()
            .await
            .unwrap();
        assert_eq!(join_res.status(), 200);
        let bob: Value = join_res.json().await.unwrap();
        let bob_token = bob["token"].as_str().unwrap().to_string();
        let bob_id = bob["member"]["id"].as_str().unwrap().to_string();
        assert_eq!(bob["member"]["role"], "editor");
        assert_ne!(bob_id, "fake");

        // Reusing consumed invite is rejected
        let reuse_inv = client
            .post(format!("{base}/api/join"))
            .json(&json!({ "inviteCode": editor_code, "name": "Carol" }))
            .send()
            .await
            .unwrap();
        assert_eq!(reuse_inv.status(), 409);

        // Editor cannot create invites (owner only)
        let editor_create_inv = client
            .post(format!("{base}/api/invites"))
            .bearer_auth(&bob_token)
            .json(&json!({ "role": "viewer" }))
            .send()
            .await
            .unwrap();
        assert_eq!(editor_create_inv.status(), 403);

        // Revoked invite is rejected
        let rev_inv: Value = client
            .post(format!("{base}/api/invites"))
            .bearer_auth(&owner_token)
            .json(&json!({ "role": "viewer" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let rev_inv_id = rev_inv["id"].as_str().unwrap();
        let rev_inv_code = rev_inv["code"].as_str().unwrap();
        assert_eq!(
            client
                .delete(format!("{base}/api/invites/{rev_inv_id}"))
                .bearer_auth(&owner_token)
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        assert_eq!(
            client
                .post(format!("{base}/api/join"))
                .json(&json!({ "inviteCode": rev_inv_code, "name": "Dan" }))
                .send()
                .await
                .unwrap()
                .status(),
            410
        );

        // Expired invite is rejected
        let exp_code = "VZ-EXPD-0001";
        let past = (Utc::now() - Duration::days(1)).to_rfc3339();
        db.conn()
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO invites (id, code_hash, role, created_by, created_at, expires_at)
                 VALUES ('exp-1', ?1, 'viewer', ?2, ?3, ?3)",
                params![hash_secret(exp_code), owner_body["member"]["id"].as_str().unwrap(), past],
            )
            .unwrap();
        assert_eq!(
            client
                .post(format!("{base}/api/join"))
                .json(&json!({ "inviteCode": exp_code, "name": "Late" }))
                .send()
                .await
                .unwrap()
                .status(),
            410
        );

        // Revoke member invalidates their token immediately
        assert_eq!(
            client
                .delete(format!("{base}/api/members/{bob_id}"))
                .bearer_auth(&owner_token)
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        assert_eq!(
            client
                .get(format!("{base}/api/me"))
                .bearer_auth(&bob_token)
                .send()
                .await
                .unwrap()
                .status(),
            401
        );

        // Rate limit join endpoint (already made several attempts above -> hits 429)
        let mut saw_429 = false;
        for _ in 0..12 {
            let r = client
                .post(format!("{base}/api/join"))
                .json(&json!({ "inviteCode": "VZ-NOPE-0000", "name": "Spam" }))
                .send()
                .await
                .unwrap();
            if r.status() == 429 {
                saw_429 = true;
                break;
            }
        }
        assert!(saw_429, "expected join rate limit to return 429");
    }
}
