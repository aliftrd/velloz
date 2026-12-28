use crate::httpclient::oauth2::{
    GOOGLE_TOKEN_URL, GoogleAuthSession, GoogleOAuthConfig, refresh_google_session_with_endpoint,
    save_google_session,
};
use crate::models::{Collection, Environment};
use crate::storage::LocalStore;
use crate::storage::secrets::{
    merge_collection_preserve_local, merge_environment_preserve_local,
    sanitize_collection_for_sync, sanitize_environment_for_sync,
};
use crate::teamserver::{PresenceState, TeamMember, TeamRole, generate_invite_code};
use crate::teamsync::coordinator::TeamSyncState;
use anyhow::{Context, Result};
use chrono::Utc;
use serde_json::{Value, json};
use std::collections::HashSet;
use uuid::Uuid;

pub const FIREBASE_IDP_URL: &str =
    "https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp";
pub const FIREBASE_REFRESH_URL: &str = "https://securetoken.googleapis.com/v1/token";

#[derive(Debug, Clone, Default)]
pub struct FirebaseRuntimeConfig {
    pub database_url: String,
    pub api_key: String,
}

impl FirebaseRuntimeConfig {
    pub fn is_configured(&self) -> bool {
        !self.database_url.trim().is_empty() && !self.api_key.trim().is_empty()
    }
}

fn rtdb_url(base_url: &str, path: &str, auth_token: &str) -> String {
    let base = base_url.trim_end_matches('/');
    let clean = path.trim_start_matches('/');
    format!("{base}/{clean}.json?auth={auth_token}")
}

/// Exchanges a Google OAuth token for a Firebase Auth ID token (trying `id_token`, then `access_token`).
pub async fn exchange_google_for_firebase_with_endpoints(
    http: &reqwest::Client,
    api_key: &str,
    session: &mut GoogleAuthSession,
    idp_endpoint: &str,
    refresh_endpoint: &str,
) -> Result<(String, String)> {
    let now = Utc::now().timestamp();
    if let (Some(uid), Some(tok)) = (&session.firebase_uid, &session.firebase_id_token) {
        if session.firebase_expires_at.is_some_and(|exp| exp > now + 300) {
            return Ok((uid.clone(), tok.clone()));
        }
    }

    if let Some(ref_tok) = session.firebase_refresh_token.clone() {
        let resp = http
            .post(format!("{refresh_endpoint}?key={api_key}"))
            .form(&[("grant_type", "refresh_token"), ("refresh_token", ref_tok.as_str())])
            .send()
            .await;
        if let Ok(r) = resp {
            if r.status().is_success() {
                if let Ok(body) = r.json::<Value>().await {
                    if let (Some(id_tok), Some(uid)) = (
                        body["id_token"].as_str(),
                        body["user_id"].as_str(),
                    ) {
                        let exp = body["expires_in"]
                            .as_str()
                            .and_then(|s| s.parse::<i64>().ok())
                            .unwrap_or(3600);
                        session.firebase_uid = Some(uid.to_string());
                        session.firebase_id_token = Some(id_tok.to_string());
                        if let Some(nr) = body["refresh_token"].as_str() {
                            session.firebase_refresh_token = Some(nr.to_string());
                        }
                        session.firebase_expires_at = Some(now + exp);
                        return Ok((uid.to_string(), id_tok.to_string()));
                    }
                }
            }
        }
    }

    let mut attempts = Vec::new();
    if let Some(id_tok) = session.id_token.as_deref().filter(|s| !s.is_empty()) {
        attempts.push(format!("id_token={id_tok}&providerId=google.com"));
    }
    if !session.access_token.is_empty() {
        attempts.push(format!("access_token={}&providerId=google.com", session.access_token));
    }

    let mut last_err = String::from("No Google token available for Firebase sign-in");
    for post_body in attempts {
        let resp = http
            .post(format!("{idp_endpoint}?key={api_key}"))
            .json(&json!({
                "postBody": post_body,
                "requestUri": "http://localhost",
                "returnIdpCredential": true,
                "returnSecureToken": true
            }))
            .send()
            .await
            .context("contact Firebase Auth signInWithIdp")?;
        if resp.status().is_success() {
            let body: Value = resp.json().await.context("parse Firebase Auth response")?;
            let id_tok = body["idToken"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Firebase response missing idToken"))?
                .to_string();
            let uid = body["localId"]
                .as_str()
                .ok_or_else(|| anyhow::anyhow!("Firebase response missing localId"))?
                .to_string();
            let exp = body["expiresIn"]
                .as_str()
                .and_then(|s| s.parse::<i64>().ok())
                .unwrap_or(3600);
            session.firebase_uid = Some(uid.clone());
            session.firebase_id_token = Some(id_tok.clone());
            session.firebase_refresh_token = body["refreshToken"].as_str().map(String::from);
            session.firebase_expires_at = Some(now + exp);
            return Ok((uid, id_tok));
        } else {
            last_err = resp.text().await.unwrap_or_default();
        }
    }

    anyhow::bail!(
        "Firebase Google sign-in failed (ensure Google Sign-In provider is enabled in Firebase Authentication): {last_err}"
    )
}

pub async fn ensure_firebase_auth(
    http: &reqwest::Client,
    fb_cfg: &FirebaseRuntimeConfig,
    google_cfg: &GoogleOAuthConfig,
    session: &mut GoogleAuthSession,
) -> Result<(String, String)> {
    let now = Utc::now().timestamp();
    if session.expires_at.is_some_and(|exp| exp <= now + 60)
        && session.refresh_token.is_some()
        && !google_cfg.client_id.trim().is_empty()
    {
        if let Ok(refreshed) =
            refresh_google_session_with_endpoint(google_cfg, session, GOOGLE_TOKEN_URL).await
        {
            *session = refreshed;
        }
    }
    let pair = exchange_google_for_firebase_with_endpoints(
        http,
        &fb_cfg.api_key,
        session,
        FIREBASE_IDP_URL,
        FIREBASE_REFRESH_URL,
    )
    .await?;
    let _ = save_google_session(session);
    Ok(pair)
}

pub async fn push_collection(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
    col: &Collection,
) -> Result<()> {
    let sanitized = sanitize_collection_for_sync(col);
    http.put(rtdb_url(
        base_url,
        &format!("workspaces/{remote_ws_id}/collections/{}", sanitized.id),
        id_token,
    ))
    .json(&sanitized)
    .send()
    .await
    .context("push collection to Firebase RTDB")?
    .error_for_status()
    .context("Firebase RTDB rejected collection write")?;
    Ok(())
}

pub async fn delete_collection(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
    col_id: &str,
) -> Result<()> {
    http.delete(rtdb_url(
        base_url,
        &format!("workspaces/{remote_ws_id}/collections/{col_id}"),
        id_token,
    ))
    .send()
    .await
    .context("delete collection in Firebase RTDB")?
    .error_for_status()
    .context("Firebase RTDB rejected collection delete")?;
    Ok(())
}

pub async fn push_environment(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
    env: &Environment,
) -> Result<()> {
    let sanitized = sanitize_environment_for_sync(env);
    http.put(rtdb_url(
        base_url,
        &format!("workspaces/{remote_ws_id}/environments/{}", sanitized.id),
        id_token,
    ))
    .json(&sanitized)
    .send()
    .await
    .context("push environment to Firebase RTDB")?
    .error_for_status()
    .context("Firebase RTDB rejected environment write")?;
    Ok(())
}

pub async fn delete_environment(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
    env_id: &str,
) -> Result<()> {
    http.delete(rtdb_url(
        base_url,
        &format!("workspaces/{remote_ws_id}/environments/{env_id}"),
        id_token,
    ))
    .send()
    .await
    .context("delete environment in Firebase RTDB")?
    .error_for_status()
    .context("Firebase RTDB rejected environment delete")?;
    Ok(())
}

pub async fn create_workspace(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    uid: &str,
    member_name: &str,
    member_email: &str,
    workspace_name: &str,
    store: &LocalStore,
    local_ws_id: &str,
) -> Result<TeamSyncState> {
    let remote_ws_id = Uuid::new_v4().to_string();
    let invite_code = generate_invite_code();
    let now = Utc::now().to_rfc3339();
    let ws_name = if workspace_name.trim().is_empty() {
        "Team Workspace"
    } else {
        workspace_name.trim()
    };

    let cols = store.list_collections(local_ws_id)?;
    let envs = store.list_environments(local_ws_id)?;
    let mut col_map = serde_json::Map::new();
    let mut env_map = serde_json::Map::new();
    let mut revisions = std::collections::HashMap::new();

    for col in &cols {
        let s = sanitize_collection_for_sync(col);
        revisions.insert(format!("collection:{}", s.id), s.revision);
        col_map.insert(s.id.clone(), serde_json::to_value(&s)?);
    }
    for env in &envs {
        let s = sanitize_environment_for_sync(env);
        revisions.insert(format!("environment:{}", s.id), s.revision);
        env_map.insert(s.id.clone(), serde_json::to_value(&s)?);
    }

    let ws_payload = json!({
        "meta": {
            "id": remote_ws_id,
            "name": ws_name,
            "inviteCode": invite_code,
            "ownerUid": uid,
            "createdAt": now,
        },
        "members": {
            uid: {
                "id": uid,
                "name": member_name,
                "email": member_email,
                "role": "owner",
                "createdAt": now,
            }
        },
        "collections": col_map,
        "environments": env_map,
    });

    http.put(rtdb_url(base_url, &format!("workspaces/{remote_ws_id}"), id_token))
        .json(&ws_payload)
        .send()
        .await
        .context("create Firebase RTDB workspace")?
        .error_for_status()
        .context("Firebase RTDB rejected workspace creation")?;

    http.put(rtdb_url(base_url, &format!("inviteCodes/{invite_code}"), id_token))
        .json(&json!({
            "workspaceId": remote_ws_id,
            "workspaceName": ws_name,
            "role": "editor",
            "createdBy": uid,
            "createdAt": now,
        }))
        .send()
        .await
        .context("register Firebase RTDB invite code")?
        .error_for_status()
        .context("Firebase RTDB rejected invite code write")?;

    let state = TeamSyncState {
        provider: Some("firebase".into()),
        invite_code: Some(invite_code),
        server_url: base_url.trim_end_matches('/').to_string(),
        remote_workspace_id: Some(remote_ws_id),
        remote_workspace_name: Some(ws_name.to_string()),
        member_id: Some(uid.to_string()),
        member_name: Some(member_name.to_string()),
        role: Some(TeamRole::Owner),
        last_seq: 0,
        revisions,
        outbox: Vec::new(),
        conflicts: Vec::new(),
    };
    store.save_sync_state(local_ws_id, &state)?;
    Ok(state)
}

pub async fn create_invite(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
    workspace_name: &str,
    uid: &str,
    role: TeamRole,
) -> Result<Value> {
    let code = generate_invite_code();
    let now = Utc::now().to_rfc3339();
    http.put(rtdb_url(base_url, &format!("inviteCodes/{code}"), id_token))
        .json(&json!({
            "workspaceId": remote_ws_id,
            "workspaceName": workspace_name,
            "role": role.as_str(),
            "createdBy": uid,
            "createdAt": now,
        }))
        .send()
        .await
        .context("create Firebase invite code")?
        .error_for_status()
        .context("Firebase RTDB rejected invite creation")?;
    Ok(json!({
        "id": code,
        "code": code,
        "role": role,
        "createdAt": now,
        "expiresAt": (Utc::now() + chrono::Duration::days(7)).to_rfc3339()
    }))
}

pub async fn join_workspace(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    uid: &str,
    member_name: &str,
    member_email: &str,
    invite_code: &str,
    store: &LocalStore,
    local_ws_id: &str,
) -> Result<TeamSyncState> {
    let code = invite_code.trim().to_uppercase();
    if code.is_empty() {
        anyhow::bail!("Invite code is required");
    }
    let inv: Value = http
        .get(rtdb_url(base_url, &format!("inviteCodes/{code}"), id_token))
        .send()
        .await
        .context("lookup invite code in Firebase RTDB")?
        .error_for_status()
        .context("Firebase RTDB rejected invite lookup")?
        .json()
        .await?;
    let Some(remote_ws_id) = inv["workspaceId"].as_str().map(String::from) else {
        anyhow::bail!("Invite code not found");
    };
    let role = TeamRole::from_db(inv["role"].as_str().unwrap_or("editor"));
    let ws_name = inv["workspaceName"]
        .as_str()
        .unwrap_or("Team Workspace")
        .to_string();
    let now = Utc::now().to_rfc3339();

    http.put(rtdb_url(
        base_url,
        &format!("workspaces/{remote_ws_id}/members/{uid}"),
        id_token,
    ))
    .json(&json!({
        "id": uid,
        "name": member_name,
        "email": member_email,
        "role": role.as_str(),
        "createdAt": now,
    }))
    .send()
    .await
    .context("join Firebase workspace")?
    .error_for_status()
    .context("Firebase RTDB rejected member join")?;

    let state = TeamSyncState {
        provider: Some("firebase".into()),
        invite_code: Some(code),
        server_url: base_url.trim_end_matches('/').to_string(),
        remote_workspace_id: Some(remote_ws_id.clone()),
        remote_workspace_name: Some(ws_name),
        member_id: Some(uid.to_string()),
        member_name: Some(member_name.to_string()),
        role: Some(role),
        ..Default::default()
    };
    store.save_sync_state(local_ws_id, &state)?;
    pull_workspace(http, base_url, id_token, &remote_ws_id, store, local_ws_id).await?;
    store.load_sync_state(local_ws_id)
}

pub async fn pull_workspace(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
    store: &LocalStore,
    local_ws_id: &str,
) -> Result<(usize, Vec<PresenceState>)> {
    let doc: Value = http
        .get(rtdb_url(base_url, &format!("workspaces/{remote_ws_id}"), id_token))
        .send()
        .await
        .context("pull workspace from Firebase RTDB")?
        .error_for_status()
        .context("Firebase RTDB rejected workspace read")?
        .json()
        .await?;

    if doc.is_null() {
        return Ok((0, vec![]));
    }

    let mut state: TeamSyncState = store.load_sync_state(local_ws_id)?;
    if let Some(name) = doc["meta"]["name"].as_str() {
        state.remote_workspace_name = Some(name.to_string());
    }
    if let Some(code) = doc["meta"]["inviteCode"].as_str() {
        state.invite_code = Some(code.to_string());
    }

    let mut changed = 0usize;
    let mut remote_col_ids = HashSet::new();
    let local_cols = store.list_collections(local_ws_id)?;
    if let Some(map) = doc["collections"].as_object() {
        for (id, val) in map {
            if let Ok(mut incoming) = serde_json::from_value::<Collection>(val.clone()) {
                incoming.id = id.clone();
                incoming.workspace_id = local_ws_id.to_string();
                remote_col_ids.insert(id.clone());
                let merged = match local_cols.iter().find(|c| c.id == *id) {
                    Some(loc) => merge_collection_preserve_local(loc, &incoming),
                    None => incoming,
                };
                store.upsert_collection(merged)?;
                state.revisions.insert(format!("collection:{id}"), 1);
                changed += 1;
            }
        }
    }
    for loc in &local_cols {
        let key = format!("collection:{}", loc.id);
        if state.revisions.contains_key(&key) && !remote_col_ids.contains(&loc.id) {
            store.delete_collection(local_ws_id, &loc.id)?;
            state.revisions.remove(&key);
            changed += 1;
        }
    }

    let mut remote_env_ids = HashSet::new();
    let local_envs = store.list_environments(local_ws_id)?;
    if let Some(map) = doc["environments"].as_object() {
        for (id, val) in map {
            if let Ok(mut incoming) = serde_json::from_value::<Environment>(val.clone()) {
                incoming.id = id.clone();
                incoming.workspace_id = local_ws_id.to_string();
                remote_env_ids.insert(id.clone());
                let merged = match local_envs.iter().find(|e| e.id == *id) {
                    Some(loc) => merge_environment_preserve_local(loc, &incoming),
                    None => incoming,
                };
                store.upsert_environment(merged)?;
                state.revisions.insert(format!("environment:{id}"), 1);
                changed += 1;
            }
        }
    }
    for loc in &local_envs {
        let key = format!("environment:{}", loc.id);
        if state.revisions.contains_key(&key) && !remote_env_ids.contains(&loc.id) {
            store.delete_environment(local_ws_id, &loc.id)?;
            state.revisions.remove(&key);
            changed += 1;
        }
    }

    let mut presence = Vec::new();
    if let Some(map) = doc["presence"].as_object() {
        for (mid, val) in map {
            let name = val["name"].as_str().unwrap_or("Teammate").to_string();
            let request_id = val["requestId"].as_str().map(String::from);
            let field = val["field"].as_str().map(String::from);
            presence.push(PresenceState {
                member_id: mid.clone(),
                name,
                request_id,
                field,
            });
        }
    }

    store.save_sync_state(local_ws_id, &state)?;
    Ok((changed, presence))
}

pub async fn list_members(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
) -> Result<Vec<TeamMember>> {
    let val: Value = http
        .get(rtdb_url(
            base_url,
            &format!("workspaces/{remote_ws_id}/members"),
            id_token,
        ))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let mut members = Vec::new();
    if let Some(map) = val.as_object() {
        for (uid, m) in map {
            members.push(TeamMember {
                id: uid.clone(),
                name: m["name"].as_str().unwrap_or("Member").to_string(),
                role: TeamRole::from_db(m["role"].as_str().unwrap_or("editor")),
                created_at: m["createdAt"].as_str().unwrap_or_default().to_string(),
                revoked_at: None,
            });
        }
    }
    Ok(members)
}

pub async fn revoke_member(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
    target_uid: &str,
) -> Result<()> {
    http.delete(rtdb_url(
        base_url,
        &format!("workspaces/{remote_ws_id}/members/{target_uid}"),
        id_token,
    ))
    .send()
    .await?
    .error_for_status()?;
    Ok(())
}

pub async fn set_presence(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
    uid: &str,
    name: &str,
    request_id: Option<String>,
    field: Option<String>,
) -> Result<()> {
    let clean_field = field.and_then(|f| {
        let t = f.trim();
        (!t.is_empty() && t.len() <= 32 && t.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'))
            .then(|| t.to_string())
    });
    http.put(rtdb_url(
        base_url,
        &format!("workspaces/{remote_ws_id}/presence/{uid}"),
        id_token,
    ))
    .json(&json!({
        "name": name,
        "requestId": request_id,
        "field": clean_field
    }))
    .send()
    .await?
    .error_for_status()?;
    Ok(())
}

pub async fn clear_presence(
    http: &reqwest::Client,
    base_url: &str,
    id_token: &str,
    remote_ws_id: &str,
    uid: &str,
) -> Result<()> {
    http.delete(rtdb_url(
        base_url,
        &format!("workspaces/{remote_ws_id}/presence/{uid}"),
        id_token,
    ))
    .send()
    .await?
    .error_for_status()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::httpclient::oauth2::GoogleAuthUser;
    use crate::models::{AuthConfig, HttpMethod, RequestItem};
    use axum::{Json, Router, extract::State, routing::{get, post}};
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};

    #[tokio::test]
    async fn firebase_rtdb_create_join_pull_strips_secrets_and_exchanges_idp() {
        let db = Arc::new(Mutex::new(HashMap::<String, Value>::new()));
        let db_get = db.clone();
        let db_put = db.clone();

        let app = Router::new()
            .route(
                "/idp",
                post(|| async {
                    Json(json!({
                        "idToken": "fb-id-tok-1",
                        "refreshToken": "fb-ref-1",
                        "localId": "uid-alice",
                        "expiresIn": "3600"
                    }))
                }),
            )
            .route(
                "/{*path}",
                get({
                    let db_get = db_get.clone();
                    move |State(()): State<()>, axum::extract::Path(p): axum::extract::Path<String>| {
                        let db_get = db_get.clone();
                        async move {
                            let clean = p.trim_end_matches(".json");
                            let guard = db_get.lock().unwrap();
                            Json(guard.get(clean).cloned().unwrap_or(Value::Null))
                        }
                    }
                })
                .put({
                    let db_put = db_put.clone();
                    move |axum::extract::Path(p): axum::extract::Path<String>, Json(body): Json<Value>| {
                        let db_put = db_put.clone();
                        async move {
                            let clean = p.trim_end_matches(".json").to_string();
                            db_put.lock().unwrap().insert(clean, body.clone());
                            Json(body)
                        }
                    }
                }),
            )
            .with_state(());

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let base = format!("http://{addr}");
        tokio::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });

        let http = reqwest::Client::new();
        let mut session = GoogleAuthSession {
            user: GoogleAuthUser {
                sub: "sub-1".into(),
                email: "alice@test.com".into(),
                name: "Alice".into(),
                picture: None,
            },
            access_token: "google-at".into(),
            refresh_token: None,
            expires_at: None,
            id_token: Some("google-id".into()),
            firebase_uid: None,
            firebase_id_token: None,
            firebase_refresh_token: None,
            firebase_expires_at: None,
        };
        let (uid, id_tok) = exchange_google_for_firebase_with_endpoints(
            &http,
            "test-api-key",
            &mut session,
            &format!("{base}/idp"),
            &format!("{base}/refresh"),
        )
        .await
        .unwrap();
        assert_eq!(uid, "uid-alice");
        assert_eq!(id_tok, "fb-id-tok-1");

        let tmp = std::env::temp_dir().join(format!("velloz-fb-test-{}", Uuid::new_v4()));
        let store_a = LocalStore::open_at(tmp.join("a")).unwrap();
        let store_b = LocalStore::open_at(tmp.join("b")).unwrap();
        let ws = "ws-1";

        let mut col = Collection::new(ws, "Payments");
        let mut req = RequestItem::new("Pay", HttpMethod::Post, "https://api.test/pay");
        req.auth = AuthConfig::Bearer {
            token: "SECRET_SHOULD_NOT_ENTER_FIREBASE".into(),
        };
        col.requests.push(req);
        store_a.upsert_collection(col).unwrap();

        let created = create_workspace(
            &http,
            &base,
            &id_tok,
            &uid,
            "Alice",
            "alice@test.com",
            "Team Payments",
            &store_a,
            ws,
        )
        .await
        .unwrap();
        let invite_code = created.invite_code.clone().unwrap();

        let all_stored = serde_json::to_string(&*db.lock().unwrap()).unwrap();
        assert!(!all_stored.contains("SECRET_SHOULD_NOT_ENTER_FIREBASE"));

        let joined = join_workspace(
            &http,
            &base,
            &id_tok,
            "uid-bob",
            "Bob",
            "bob@test.com",
            &invite_code,
            &store_b,
            ws,
        )
        .await
        .unwrap();
        assert_eq!(joined.remote_workspace_name.as_deref(), Some("Team Payments"));
        assert_eq!(store_b.list_collections(ws).unwrap().len(), 1);
        assert_eq!(store_b.list_collections(ws).unwrap()[0].name, "Payments");

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
