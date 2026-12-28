use crate::state::AppState;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};
use velloz_core::gitfolder::sync::{export_to_git_folder, import_from_git_folder};
use velloz_core::mcpserver::McpServerStatus;
use velloz_core::models::McpSettings;
use velloz_core::ota::{OtaUpdateInfo, check_for_update};
use velloz_core::storage::secrets::{
    merge_collection_preserve_local, merge_environment_preserve_local,
};
use velloz_core::teamserver::LocalTeamServerStatus;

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
pub fn get_team_server_status(state: State<'_, AppState>) -> LocalTeamServerStatus {
    state.team_server.status()
}

#[tauri::command]
pub async fn start_team_server(
    state: State<'_, AppState>,
    port: u16,
) -> Result<LocalTeamServerStatus, String> {
    state
        .team_server
        .start(port)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn stop_team_server(state: State<'_, AppState>) -> LocalTeamServerStatus {
    state.team_server.stop()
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
