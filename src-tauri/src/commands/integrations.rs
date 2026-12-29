use crate::state::AppState;
use chrono::Utc;
use std::collections::HashMap;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_updater::UpdaterExt;
use velloz_core::events;
use velloz_core::gitsync::git::{
    ConflictChoice, GitSyncStatus, PullResult, PushResult, git_sync_abort_pull,
    git_sync_disconnect, git_sync_pull, git_sync_push, git_sync_resolve_conflicts, git_sync_setup,
    git_sync_status,
};
use velloz_core::mcpserver::McpServerStatus;
use velloz_core::models::McpSettings;
use velloz_core::ota::{CURRENT_VERSION, OtaProgressEvent, OtaUpdateInfo};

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
pub async fn check_ota_update(app: AppHandle) -> Result<OtaUpdateInfo, String> {
    let updater = app
        .updater()
        .map_err(|e| format!("In-app updater is not configured: {e}"))?;
    match updater.check().await {
        Ok(Some(update)) => Ok(OtaUpdateInfo {
            current_version: update.current_version.clone(),
            latest_version: update.version.clone(),
            available: true,
            release_notes: update.body.clone(),
            download_url: None,
            sha256: None,
            source: "in-app-updater".to_string(),
            message: format!("Version v{} is ready to install.", update.version),
            checked_at: Utc::now().to_rfc3339(),
        }),
        Ok(None) => Ok(OtaUpdateInfo {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: CURRENT_VERSION.to_string(),
            available: false,
            release_notes: None,
            download_url: None,
            sha256: None,
            source: "in-app-updater".to_string(),
            message: "Velloz is up to date.".to_string(),
            checked_at: Utc::now().to_rfc3339(),
        }),
        Err(e) => {
            let msg = e.to_string();
            if msg.contains("404") {
                Err("No in-app update package has been published for the latest release yet."
                    .to_string())
            } else {
                Err(format!("Update check failed: {msg}"))
            }
        }
    }
}

#[tauri::command]
pub async fn install_ota_update(app: AppHandle) -> Result<(), String> {
    let updater = app
        .updater()
        .map_err(|e| format!("In-app updater is not configured: {e}"))?;
    let _ = app.emit(
        events::OTA_PROGRESS,
        OtaProgressEvent {
            stage: "checking".to_string(),
            downloaded_bytes: 0,
            total_bytes: None,
            message: "Checking update package...".to_string(),
        },
    );
    let Some(update) = updater
        .check()
        .await
        .map_err(|e| format!("Update check failed: {e}"))?
    else {
        let _ = app.emit(
            events::OTA_PROGRESS,
            OtaProgressEvent {
                stage: "up_to_date".to_string(),
                downloaded_bytes: 0,
                total_bytes: None,
                message: "Velloz is already up to date.".to_string(),
            },
        );
        return Ok(());
    };

    let mut downloaded: u64 = 0;
    let progress_app = app.clone();
    let finish_app = app.clone();
    update
        .download_and_install(
            move |chunk_len, content_len| {
                downloaded += chunk_len as u64;
                let msg = match content_len {
                    Some(total) if total > 0 => {
                        let pct = ((downloaded as f64 / total as f64) * 100.0).min(100.0);
                        format!("Downloading update... {pct:.0}%")
                    }
                    _ => format!(
                        "Downloading update... {:.1} MB",
                        downloaded as f64 / 1_048_576.0
                    ),
                };
                let _ = progress_app.emit(
                    events::OTA_PROGRESS,
                    OtaProgressEvent {
                        stage: "downloading".to_string(),
                        downloaded_bytes: downloaded,
                        total_bytes: content_len,
                        message: msg,
                    },
                );
            },
            move || {
                let _ = finish_app.emit(
                    events::OTA_PROGRESS,
                    OtaProgressEvent {
                        stage: "installing".to_string(),
                        downloaded_bytes: downloaded,
                        total_bytes: Some(downloaded),
                        message: "Verifying signature and installing update...".to_string(),
                    },
                );
            },
        )
        .await
        .map_err(|e| format!("Failed to install update: {e}"))?;

    let _ = app.emit(
        events::OTA_PROGRESS,
        OtaProgressEvent {
            stage: "restarting".to_string(),
            downloaded_bytes: downloaded,
            total_bytes: Some(downloaded),
            message: "Update installed. Restarting Velloz...".to_string(),
        },
    );
    app.restart();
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

#[tauri::command]
pub async fn git_sync_setup_cmd(
    state: State<'_, AppState>,
    workspace_id: String,
    repo_url: Option<String>,
    local_path: Option<String>,
) -> Result<GitSyncStatus, String> {
    let store = state.store.lock().unwrap().clone();
    tokio::task::spawn_blocking(move || {
        git_sync_setup(&store, &workspace_id, repo_url.as_deref(), local_path.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_sync_disconnect_cmd(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<(), String> {
    let store = state.store.lock().unwrap().clone();
    tokio::task::spawn_blocking(move || git_sync_disconnect(&store, &workspace_id))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_sync_status_cmd(
    state: State<'_, AppState>,
    workspace_id: String,
    fetch_remote: Option<bool>,
) -> Result<GitSyncStatus, String> {
    let store = state.store.lock().unwrap().clone();
    let fetch = fetch_remote.unwrap_or(false);
    tokio::task::spawn_blocking(move || git_sync_status(&store, &workspace_id, fetch))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_sync_pull_cmd(
    state: State<'_, AppState>,
    workspace_id: String,
    confirm_deletions: Option<bool>,
) -> Result<PullResult, String> {
    let store = state.store.lock().unwrap().clone();
    let confirm = confirm_deletions.unwrap_or(false);
    tokio::task::spawn_blocking(move || git_sync_pull(&store, &workspace_id, confirm))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_sync_resolve_conflicts_cmd(
    state: State<'_, AppState>,
    workspace_id: String,
    choices: HashMap<String, ConflictChoice>,
    confirm_deletions: Option<bool>,
) -> Result<PullResult, String> {
    let store = state.store.lock().unwrap().clone();
    let confirm = confirm_deletions.unwrap_or(false);
    tokio::task::spawn_blocking(move || {
        git_sync_resolve_conflicts(&store, &workspace_id, &choices, confirm)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_sync_abort_pull_cmd(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<(), String> {
    let store = state.store.lock().unwrap().clone();
    tokio::task::spawn_blocking(move || git_sync_abort_pull(&store, &workspace_id))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn git_sync_push_cmd(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<PushResult, String> {
    let store = state.store.lock().unwrap().clone();
    tokio::task::spawn_blocking(move || git_sync_push(&store, &workspace_id))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}
