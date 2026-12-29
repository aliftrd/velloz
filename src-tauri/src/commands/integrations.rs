use crate::state::AppState;
use chrono::Utc;
use serde_json::{Value, json};
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;
use tauri_plugin_updater::UpdaterExt;
use velloz_core::events;
use velloz_core::httpclient::oauth2::{
    GOOGLE_AUTH_URL, GOOGLE_TOKEN_URL, GOOGLE_USERINFO_URL, GoogleAuthUser, GoogleOAuthConfig,
    clear_google_session_file, load_google_session_file, refresh_google_session_with_endpoint,
    run_google_pkce_login, save_google_session_file,
};
use velloz_core::mcpserver::McpServerStatus;
use velloz_core::models::McpSettings;
use velloz_core::ota::{CURRENT_VERSION, OtaProgressEvent, OtaUpdateInfo};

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

fn google_session_path(state: &State<'_, AppState>) -> PathBuf {
    state
        .store
        .lock()
        .unwrap()
        .root()
        .join("google_auth_session.json")
}

#[tauri::command]
pub async fn google_auth_get_state(state: State<'_, AppState>) -> Result<Value, String> {
    let cfg = embedded_google_config();
    let configured = !cfg.client_id.trim().is_empty();
    let session_path = google_session_path(&state);
    // Stored in the local app data dir instead of OS keychain so ad-hoc builds,
    // updates, offline launches, and expired tokens never prompt or log the user out.
    let session = load_google_session_file(&session_path).ok().flatten();
    if let Some(ref s) = session {
        let expiring = s
            .expires_at
            .is_some_and(|exp| exp <= Utc::now().timestamp() + 60);
        if expiring && configured && s.refresh_token.is_some() {
            let refresh_cfg = cfg.clone();
            let refresh_session = s.clone();
            let refresh_path = session_path.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(refreshed) = refresh_google_session_with_endpoint(
                    &refresh_cfg,
                    &refresh_session,
                    GOOGLE_TOKEN_URL,
                )
                .await
                {
                    let _ = save_google_session_file(&refresh_path, &refreshed);
                }
            });
        }
    }
    Ok(json!({
        "user": session.map(|s| s.user),
        "configured": configured,
    }))
}

#[tauri::command]
pub async fn google_auth_login(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<GoogleAuthUser, String> {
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
    let session_path = google_session_path(&state);
    save_google_session_file(&session_path, &session).map_err(|e| e.to_string())?;
    Ok(session.user)
}

#[tauri::command]
pub fn google_auth_logout(state: State<'_, AppState>) -> Result<(), String> {
    let session_path = google_session_path(&state);
    clear_google_session_file(&session_path).map_err(|e| e.to_string())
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
