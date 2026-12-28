use crate::commands::integrations::get_firebase_auth_tuple;
use crate::state::AppState;
use tauri::{AppHandle, Emitter, State};
use velloz_core::events;
use velloz_core::importer::{
    OpenApiExportResult, export_openapi_30, export_postman_environment, export_postman_v21,
};
use velloz_core::models::{
    Collection, CookieItem, EnvVariable, Environment, FlowDocument, HistoryEntry, WorkbenchSession,
    Workspace,
};
use velloz_core::teamserver::SyncItemType;
use velloz_core::teamsync::coordinator::{
    TeamSyncState, keychain_account, load_device_token, queue_collection_upsert,
    queue_environment_upsert, queue_item_delete, sync_now,
};
use velloz_core::teamsync::firebase as fb;

fn spawn_best_effort_sync(app: AppHandle, state: &AppState, workspace_id: String) {
    let Ok(store) = state.store.lock() else { return };
    let sync_state: TeamSyncState = store.load_sync_state(&workspace_id).unwrap_or_default();
    if sync_state.server_url.trim().is_empty() {
        return;
    }
    let store_clone = store.clone();
    drop(store);
    let acct = keychain_account(&workspace_id, &sync_state.server_url);
    let Ok(Some(token)) = load_device_token(&acct) else { return };
    let http = state.team_sync.http().clone();
    let status = state.team_sync.connection_status();
    tauri::async_runtime::spawn(async move {
        if let Ok(rep) = sync_now(&http, &token, &store_clone, &workspace_id).await {
            let latest: TeamSyncState = store_clone.load_sync_state(&workspace_id).unwrap_or_default();
            let _ = app.emit(
                events::SYNC_EVENT,
                serde_json::json!({
                    "workspaceId": workspace_id,
                    "status": status,
                    "pushed": rep.pushed,
                    "pulled": rep.pulled,
                    "outboxCount": latest.outbox.len(),
                    "conflicts": rep.conflicts
                }),
            );
        }
    });
}

#[tauri::command]
pub fn list_workspaces(state: State<'_, AppState>) -> Result<Vec<Workspace>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.list_workspaces().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_workspace(state: State<'_, AppState>, name: String) -> Result<Workspace, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    let mut workspaces = store.list_workspaces().map_err(|e| e.to_string())?;
    let ws = Workspace::new(name);
    workspaces.push(ws.clone());
    store
        .save_workspaces(&workspaces)
        .map_err(|e| e.to_string())?;
    Ok(ws)
}

#[tauri::command]
pub fn rename_workspace(
    state: State<'_, AppState>,
    workspace_id: String,
    name: String,
) -> Result<Workspace, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .rename_workspace(&workspace_id, &name)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_workspace(state: State<'_, AppState>, workspace_id: String) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .delete_workspace(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_collections(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<Collection>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .list_collections(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_collection(
    app: AppHandle,
    state: State<'_, AppState>,
    collection: Collection,
) -> Result<Collection, String> {
    let (saved, fb_remote) = {
        let store = state.store.lock().map_err(|e| e.to_string())?;
        let saved = store.upsert_collection(collection).map_err(|e| e.to_string())?;
        let sync_state: TeamSyncState = store
            .load_sync_state(&saved.workspace_id)
            .unwrap_or_default();
        if sync_state.provider.as_deref() == Some("firebase") {
            (saved, sync_state.remote_workspace_id)
        } else {
            if !sync_state.server_url.trim().is_empty() {
                let _ = queue_collection_upsert(&store, &saved.workspace_id, &saved);
            }
            (saved, None)
        }
    };
    if let Some(remote_id) = fb_remote {
        let ts = state.team_sync.clone();
        let col_clone = saved.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok((fb_cfg, _, tok, _, _)) = get_firebase_auth_tuple(&ts).await {
                let _ = fb::push_collection(ts.http(), &fb_cfg.database_url, &tok, &remote_id, &col_clone).await;
            }
        });
    } else {
        spawn_best_effort_sync(app, &state, saved.workspace_id.clone());
    }
    Ok(saved)
}

#[tauri::command]
pub fn delete_collection(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_id: String,
    collection_id: String,
) -> Result<(), String> {
    let fb_remote = {
        let store = state.store.lock().map_err(|e| e.to_string())?;
        let sync_state: TeamSyncState = store.load_sync_state(&workspace_id).unwrap_or_default();
        let remote = if sync_state.provider.as_deref() == Some("firebase") {
            sync_state.remote_workspace_id
        } else {
            if !sync_state.server_url.trim().is_empty() {
                let _ = queue_item_delete(
                    &store,
                    &workspace_id,
                    SyncItemType::Collection,
                    &collection_id,
                    None,
                    Some(collection_id.clone()),
                );
            }
            None
        };
        store
            .delete_collection(&workspace_id, &collection_id)
            .map_err(|e| e.to_string())?;
        remote
    };
    if let Some(remote_id) = fb_remote {
        let ts = state.team_sync.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok((fb_cfg, _, tok, _, _)) = get_firebase_auth_tuple(&ts).await {
                let _ = fb::delete_collection(ts.http(), &fb_cfg.database_url, &tok, &remote_id, &collection_id).await;
            }
        });
    } else {
        spawn_best_effort_sync(app, &state, workspace_id);
    }
    Ok(())
}

#[tauri::command]
pub fn export_collection_postman(collection: Collection) -> Result<String, String> {
    export_postman_v21(&collection).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_collection_openapi(collection: Collection) -> Result<OpenApiExportResult, String> {
    export_openapi_30(&collection).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_text_file(path: String, content: String) -> Result<(), String> {
    std::fs::write(&path, content).map_err(|e| format!("write {path}: {e}"))
}

#[tauri::command]
pub fn list_environments(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<Environment>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .list_environments(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_environment(
    app: AppHandle,
    state: State<'_, AppState>,
    environment: Environment,
) -> Result<Environment, String> {
    let (saved, fb_remote) = {
        let store = state.store.lock().map_err(|e| e.to_string())?;
        let saved = store
            .upsert_environment(environment)
            .map_err(|e| e.to_string())?;
        let sync_state: TeamSyncState = store
            .load_sync_state(&saved.workspace_id)
            .unwrap_or_default();
        if sync_state.provider.as_deref() == Some("firebase") {
            (saved, sync_state.remote_workspace_id)
        } else {
            if !sync_state.server_url.trim().is_empty() {
                let _ = queue_environment_upsert(&store, &saved.workspace_id, &saved);
            }
            (saved, None)
        }
    };
    if let Some(remote_id) = fb_remote {
        let ts = state.team_sync.clone();
        let env_clone = saved.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok((fb_cfg, _, tok, _, _)) = get_firebase_auth_tuple(&ts).await {
                let _ = fb::push_environment(ts.http(), &fb_cfg.database_url, &tok, &remote_id, &env_clone).await;
            }
        });
    } else {
        spawn_best_effort_sync(app, &state, saved.workspace_id.clone());
    }
    Ok(saved)
}

#[tauri::command]
pub fn delete_environment(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace_id: String,
    environment_id: String,
) -> Result<(), String> {
    let fb_remote = {
        let store = state.store.lock().map_err(|e| e.to_string())?;
        let sync_state: TeamSyncState = store.load_sync_state(&workspace_id).unwrap_or_default();
        let remote = if sync_state.provider.as_deref() == Some("firebase") {
            sync_state.remote_workspace_id
        } else {
            if !sync_state.server_url.trim().is_empty() {
                let _ = queue_item_delete(
                    &store,
                    &workspace_id,
                    SyncItemType::Environment,
                    &environment_id,
                    None,
                    None,
                );
            }
            None
        };
        store
            .delete_environment(&workspace_id, &environment_id)
            .map_err(|e| e.to_string())?;
        remote
    };
    if let Some(remote_id) = fb_remote {
        let ts = state.team_sync.clone();
        tauri::async_runtime::spawn(async move {
            if let Ok((fb_cfg, _, tok, _, _)) = get_firebase_auth_tuple(&ts).await {
                let _ = fb::delete_environment(ts.http(), &fb_cfg.database_url, &tok, &remote_id, &environment_id).await;
            }
        });
    } else {
        spawn_best_effort_sync(app, &state, workspace_id);
    }
    Ok(())
}

#[tauri::command]
pub fn export_environment_postman(environment: Environment) -> Result<String, String> {
    export_postman_environment(&environment).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_globals(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<EnvVariable>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.load_globals(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_globals(
    state: State<'_, AppState>,
    workspace_id: String,
    globals: Vec<EnvVariable>,
) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .save_globals(&workspace_id, &globals)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_cookies(state: State<'_, AppState>) -> Result<Vec<CookieItem>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.load_cookies().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_cookie(
    state: State<'_, AppState>,
    cookie: CookieItem,
) -> Result<Vec<CookieItem>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_cookie(cookie).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_cookie(
    state: State<'_, AppState>,
    cookie_id: String,
) -> Result<Vec<CookieItem>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.delete_cookie(&cookie_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_cookies(state: State<'_, AppState>) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.save_cookies(&[]).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_history(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<HistoryEntry>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.load_history(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_history_entry(
    state: State<'_, AppState>,
    workspace_id: String,
    entry_id: String,
) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .delete_history_entry(&workspace_id, &entry_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_history(state: State<'_, AppState>, workspace_id: String) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .clear_history(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_session(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<WorkbenchSession, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.load_session(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_session(state: State<'_, AppState>, session: WorkbenchSession) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.save_session(&session).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn load_flows(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<FlowDocument>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.list_flows(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_flow(state: State<'_, AppState>, flow: FlowDocument) -> Result<FlowDocument, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_flow(flow).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_flow(
    state: State<'_, AppState>,
    workspace_id: String,
    flow_id: String,
) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .delete_flow(&workspace_id, &flow_id)
        .map_err(|e| e.to_string())
}
