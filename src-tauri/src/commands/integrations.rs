use crate::state::AppState;
use chrono::Utc;
use serde_json::{Value, json};
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use velloz_core::events;
use velloz_core::gitfolder::sync::{export_to_git_folder, import_from_git_folder};
use velloz_core::httpclient::oauth2::{
    GOOGLE_AUTH_URL, GOOGLE_TOKEN_URL, GOOGLE_USERINFO_URL, GoogleAuthUser, GoogleOAuthConfig,
    clear_google_session, load_google_session, refresh_google_session_with_endpoint,
    run_google_pkce_login, save_google_session,
};
use velloz_core::mcpserver::McpServerStatus;
use velloz_core::models::McpSettings;
use velloz_core::ota::{OtaUpdateInfo, check_for_update};
use velloz_core::storage::secrets::{
    merge_collection_preserve_local, merge_environment_preserve_local,
};
use velloz_core::teamserver::{SyncItemType, TeamRole};
use velloz_core::teamsync::coordinator::{
    ConflictChoice, TeamSyncState, delete_device_token, keychain_account, load_device_token,
    queue_collection_upsert, queue_environment_upsert, resolve_conflict, store_device_token,
    sync_now,
};

fn build_status_json(state: &AppState, workspace_id: &str) -> Result<Value, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    let sync_state: TeamSyncState = store
        .load_sync_state(workspace_id)
        .map_err(|e| e.to_string())?;
    let conn_status = if sync_state.server_url.trim().is_empty() {
        "offline".to_string()
    } else if state.team_sync.active_workspace_id().as_deref() == Some(workspace_id) {
        state.team_sync.connection_status()
    } else {
        "offline".to_string()
    };
    Ok(json!({
        "status": conn_status,
        "serverUrl": sync_state.server_url,
        "remoteWorkspaceId": sync_state.remote_workspace_id,
        "remoteWorkspaceName": sync_state.remote_workspace_name,
        "memberId": sync_state.member_id,
        "memberName": sync_state.member_name,
        "role": sync_state.role,
        "lastSeq": sync_state.last_seq,
        "outboxCount": sync_state.outbox.len(),
        "conflicts": sync_state.conflicts,
        "presence": state.team_sync.presence_list(),
    }))
}

fn load_team_auth(state: &AppState, workspace_id: &str) -> Result<(String, String), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    let sync_state: TeamSyncState = store
        .load_sync_state(workspace_id)
        .map_err(|e| e.to_string())?;
    if sync_state.server_url.trim().is_empty() {
        return Err("Not connected to a team server".into());
    }
    let acct = keychain_account(workspace_id, &sync_state.server_url);
    let token = load_device_token(&acct)
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "Missing device token in OS keychain".to_string())?;
    Ok((sync_state.server_url.trim_end_matches('/').to_string(), token))
}

fn activate_team_session(
    app: AppHandle,
    state: &AppState,
    workspace_id: &str,
    server_url: &str,
    body: &Value,
    seed_local: bool,
) -> Result<Value, String> {
    let token = body["token"]
        .as_str()
        .ok_or_else(|| "Server response missing token".to_string())?;
    let normalized_url = server_url.trim_end_matches('/').to_string();
    let acct = keychain_account(workspace_id, &normalized_url);
    store_device_token(&acct, token).map_err(|e| e.to_string())?;

    let store_clone = {
        let store = state.store.lock().map_err(|e| e.to_string())?;
        let sync_state = TeamSyncState {
            server_url: normalized_url.clone(),
            remote_workspace_id: body["workspace"]["id"].as_str().map(String::from),
            remote_workspace_name: body["workspace"]["name"].as_str().map(String::from),
            member_id: body["member"]["id"].as_str().map(String::from),
            member_name: body["member"]["name"].as_str().map(String::from),
            role: serde_json::from_value::<TeamRole>(body["member"]["role"].clone()).ok(),
            ..Default::default()
        };
        store
            .save_sync_state(workspace_id, &sync_state)
            .map_err(|e| e.to_string())?;
        if seed_local {
            if let Ok(cols) = store.list_collections(workspace_id) {
                for col in &cols {
                    let _ = queue_collection_upsert(&store, workspace_id, col);
                }
            }
            if let Ok(envs) = store.list_environments(workspace_id) {
                for env in &envs {
                    let _ = queue_environment_upsert(&store, workspace_id, env);
                }
            }
        }
        store.clone()
    };

    let app_sync = app.clone();
    let app_pres = app;
    state.team_sync.start(
        store_clone,
        workspace_id.to_string(),
        normalized_url,
        token.to_string(),
        move |ev| {
            let _ = app_sync.emit(events::SYNC_EVENT, ev);
        },
        move |list| {
            let _ = app_pres.emit(events::TEAM_PRESENCE, list);
        },
    );
    build_status_json(state, workspace_id)
}

#[tauri::command]
pub fn team_get_status(state: State<'_, AppState>, workspace_id: String) -> Result<Value, String> {
    build_status_json(&state, &workspace_id)
}

#[tauri::command]
pub async fn team_setup_owner(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_id: String,
    server_url: String,
    setup_code: String,
    name: String,
    workspace_name: Option<String>,
) -> Result<Value, String> {
    let url = format!("{}/api/setup", server_url.trim_end_matches('/'));
    let resp = state
        .team_sync
        .http()
        .post(url)
        .json(&json!({
            "setupCode": setup_code,
            "name": name,
            "workspaceName": workspace_name,
        }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body["error"].as_str().unwrap_or("Setup failed").to_string());
    }
    activate_team_session(app, &state, &workspace_id, &server_url, &body, true)
}

#[tauri::command]
pub async fn team_join(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_id: String,
    server_url: String,
    invite_code: String,
    name: String,
) -> Result<Value, String> {
    let url = format!("{}/api/join", server_url.trim_end_matches('/'));
    let resp = state
        .team_sync
        .http()
        .post(url)
        .json(&json!({ "inviteCode": invite_code, "name": name }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body["error"].as_str().unwrap_or("Join failed").to_string());
    }
    activate_team_session(app, &state, &workspace_id, &server_url, &body, false)
}

#[tauri::command]
pub fn team_disconnect(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Value, String> {
    state.team_sync.stop();
    let store = state.store.lock().map_err(|e| e.to_string())?;
    let sync_state: TeamSyncState = store
        .load_sync_state(&workspace_id)
        .map_err(|e| e.to_string())?;
    if !sync_state.server_url.trim().is_empty() {
        let acct = keychain_account(&workspace_id, &sync_state.server_url);
        let _ = delete_device_token(&acct);
    }
    store
        .save_sync_state(&workspace_id, &TeamSyncState::default())
        .map_err(|e| e.to_string())?;
    drop(store);
    let _ = app.emit(events::TEAM_PRESENCE, json!([]));
    build_status_json(&state, &workspace_id)
}

#[tauri::command]
pub async fn team_create_invite(
    state: State<'_, AppState>,
    workspace_id: String,
    role: String,
    expires_in_days: Option<i64>,
) -> Result<Value, String> {
    let (base, token) = load_team_auth(&state, &workspace_id)?;
    let resp = state
        .team_sync
        .http()
        .post(format!("{base}/api/invites"))
        .bearer_auth(token)
        .json(&json!({ "role": role, "expiresInDays": expires_in_days.unwrap_or(7) }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body["error"].as_str().unwrap_or("Invite failed").to_string());
    }
    Ok(body)
}

#[tauri::command]
pub async fn team_list_invites(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Value, String> {
    let (base, token) = load_team_auth(&state, &workspace_id)?;
    let resp = state
        .team_sync
        .http()
        .get(format!("{base}/api/invites"))
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body["error"].as_str().unwrap_or("Failed to list invites").to_string());
    }
    Ok(body)
}

#[tauri::command]
pub async fn team_revoke_invite(
    state: State<'_, AppState>,
    workspace_id: String,
    invite_id: String,
) -> Result<Value, String> {
    let (base, token) = load_team_auth(&state, &workspace_id)?;
    let resp = state
        .team_sync
        .http()
        .delete(format!("{base}/api/invites/{invite_id}"))
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body["error"].as_str().unwrap_or("Failed to revoke invite").to_string());
    }
    Ok(body)
}

#[tauri::command]
pub async fn team_list_members(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Value, String> {
    let (base, token) = load_team_auth(&state, &workspace_id)?;
    let resp = state
        .team_sync
        .http()
        .get(format!("{base}/api/members"))
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body["error"].as_str().unwrap_or("Failed to list members").to_string());
    }
    Ok(body)
}

#[tauri::command]
pub async fn team_revoke_member(
    state: State<'_, AppState>,
    workspace_id: String,
    member_id: String,
) -> Result<Value, String> {
    let (base, token) = load_team_auth(&state, &workspace_id)?;
    let resp = state
        .team_sync
        .http()
        .delete(format!("{base}/api/members/{member_id}"))
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    let body: Value = resp.json().await.map_err(|e| e.to_string())?;
    if !status.is_success() {
        return Err(body["error"].as_str().unwrap_or("Failed to revoke member").to_string());
    }
    Ok(body)
}

#[tauri::command]
pub async fn team_sync_now(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Value, String> {
    let (_, token) = load_team_auth(&state, &workspace_id)?;
    let store = state.store.lock().map_err(|e| e.to_string())?.clone();
    let rep = sync_now(state.team_sync.http(), &token, &store, &workspace_id)
        .await
        .map_err(|e| e.to_string())?;
    let status_val = build_status_json(&state, &workspace_id)?;
    let _ = app.emit(
        events::SYNC_EVENT,
        json!({
            "workspaceId": workspace_id,
            "status": status_val["status"],
            "pushed": rep.pushed,
            "pulled": rep.pulled,
            "outboxCount": status_val["outboxCount"],
            "conflicts": rep.conflicts,
        }),
    );
    Ok(status_val)
}

#[tauri::command]
pub async fn team_resolve_conflict(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_id: String,
    item_type: SyncItemType,
    item_id: String,
    choice: ConflictChoice,
) -> Result<Value, String> {
    let (_, token) = load_team_auth(&state, &workspace_id)?;
    let store = state.store.lock().map_err(|e| e.to_string())?.clone();
    let rep = resolve_conflict(
        state.team_sync.http(),
        &token,
        &store,
        &workspace_id,
        item_type,
        &item_id,
        choice,
    )
    .await
    .map_err(|e| e.to_string())?;
    let status_val = build_status_json(&state, &workspace_id)?;
    let _ = app.emit(
        events::SYNC_EVENT,
        json!({
            "workspaceId": workspace_id,
            "status": status_val["status"],
            "pushed": rep.pushed,
            "pulled": rep.pulled + 1,
            "outboxCount": status_val["outboxCount"],
            "conflicts": rep.conflicts,
        }),
    );
    Ok(status_val)
}

#[tauri::command]
pub fn team_send_presence(
    state: State<'_, AppState>,
    workspace_id: String,
    request_id: Option<String>,
    field: Option<String>,
) {
    if state.team_sync.active_workspace_id().as_deref() == Some(workspace_id.as_str()) {
        state.team_sync.send_presence(request_id, field);
    }
}

// Embedded at compile time via env (e.g. GitHub Actions secrets); users cannot override it in UI.
fn embedded_google_config() -> GoogleOAuthConfig {
    let client_id = option_env!("VELLOZ_GOOGLE_CLIENT_ID")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or_else(|| {
            std::env::var("VELLOZ_GOOGLE_CLIENT_ID")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        })
        .unwrap_or_default();
    let client_secret = option_env!("VELLOZ_GOOGLE_CLIENT_SECRET")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or_else(|| {
            std::env::var("VELLOZ_GOOGLE_CLIENT_SECRET")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        });
    GoogleOAuthConfig {
        client_id,
        client_secret,
    }
}

#[tauri::command]
pub async fn google_auth_get_state() -> Result<Value, String> {
    let cfg = embedded_google_config();
    let configured = !cfg.client_id.trim().is_empty();
    let mut session = load_google_session().map_err(|e| e.to_string())?;
    if let Some(ref s) = session {
        let expiring = s
            .expires_at
            .is_some_and(|exp| exp <= Utc::now().timestamp() + 60);
        if expiring {
            if configured {
                match refresh_google_session_with_endpoint(&cfg, s, GOOGLE_TOKEN_URL).await {
                    Ok(refreshed) => {
                        let _ = save_google_session(&refreshed);
                        session = Some(refreshed);
                    }
                    Err(_) => {
                        let _ = clear_google_session();
                        session = None;
                    }
                }
            } else {
                let _ = clear_google_session();
                session = None;
            }
        }
    }
    Ok(json!({
        "user": session.map(|s| s.user),
        "configured": configured,
    }))
}

#[tauri::command]
pub async fn google_auth_login(app: AppHandle) -> Result<GoogleAuthUser, String> {
    let cfg = embedded_google_config();
    if cfg.client_id.trim().is_empty() {
        return Err("Google OAuth is not configured in this build.".to_string());
    }
    let session = run_google_pkce_login(
        &cfg,
        GOOGLE_AUTH_URL,
        GOOGLE_TOKEN_URL,
        GOOGLE_USERINFO_URL,
        Duration::from_secs(180),
        move |url| {
            app.opener()
                .open_url(&url, None::<&str>)
                .map_err(|e| format!("open browser: {e}"))
        },
    )
    .await
    .map_err(|e| e.to_string())?;
    save_google_session(&session).map_err(|e| e.to_string())?;
    Ok(session.user)
}

#[tauri::command]
pub fn google_auth_logout() -> Result<(), String> {
    clear_google_session().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_mcp_status(state: State<'_, AppState>) -> McpServerStatus {
    state.mcp.status()
}

#[tauri::command]
pub async fn start_mcp_server(
    state: State<'_, AppState>,
    settings: McpSettings,
) -> Result<McpServerStatus, String> {
    state.mcp.start(settings).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn stop_mcp_server(state: State<'_, AppState>) -> Result<McpServerStatus, String> {
    state.mcp.stop().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_workspace_git_folder(
    state: State<'_, AppState>,
    workspace_id: String,
    repo_root: String,
) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    let cols = store
        .list_collections(&workspace_id)
        .map_err(|e| e.to_string())?;
    let envs = store
        .list_environments(&workspace_id)
        .map_err(|e| e.to_string())?;
    export_to_git_folder(&PathBuf::from(repo_root), &cols, &envs).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_workspace_git_folder(
    state: State<'_, AppState>,
    workspace_id: String,
    repo_root: String,
) -> Result<(usize, usize), String> {
    let (cols, envs) =
        import_from_git_folder(&PathBuf::from(repo_root)).map_err(|e| e.to_string())?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    let local_cols = store
        .list_collections(&workspace_id)
        .map_err(|e| e.to_string())?;
    let local_envs = store
        .list_environments(&workspace_id)
        .map_err(|e| e.to_string())?;
    for mut c in cols.clone() {
        c.workspace_id = workspace_id.clone();
        let merged = match local_cols.iter().find(|loc| loc.id == c.id) {
            Some(loc) => merge_collection_preserve_local(loc, &c),
            None => c,
        };
        store.upsert_collection(merged).map_err(|e| e.to_string())?;
    }
    for mut e in envs.clone() {
        e.workspace_id = workspace_id.clone();
        let merged = match local_envs.iter().find(|loc| loc.id == e.id) {
            Some(loc) => merge_environment_preserve_local(loc, &e),
            None => e,
        };
        store.upsert_environment(merged).map_err(|e| e.to_string())?;
    }
    Ok((cols.len(), envs.len()))
}

#[tauri::command]
pub async fn check_ota_update(
    github_repo: Option<String>,
    custom_manifest_url: Option<String>,
) -> Result<OtaUpdateInfo, String> {
    check_for_update(github_repo.as_deref(), custom_manifest_url.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_always_on_top(app: AppHandle, always_on_top: bool) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_always_on_top(always_on_top)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}
