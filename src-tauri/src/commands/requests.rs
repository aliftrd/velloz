use crate::state::AppState;
use chrono::Utc;
use std::collections::HashMap;
use tauri::State;
use uuid::Uuid;
use velloz_core::httpclient::engine::execute_http_request_with_cookies;
use velloz_core::httpclient::graphql::introspect_schema;
use velloz_core::httpclient::oauth2::{OAuth2TokenRequest, OAuth2TokenResponse, fetch_oauth2_token};
use velloz_core::models::{
    GraphQLIntrospectionResult, HistoryEntry, HttpResponse, KeyValue, RequestItem,
};
use velloz_core::vars::VariableContext;

#[tauri::command]
pub async fn send_http_request(
    state: State<'_, AppState>,
    workspace_id: Option<String>,
    request: RequestItem,
    env_vars: HashMap<String, String>,
) -> Result<HttpResponse, String> {
    let stored_cookies = {
        let store = state.store.lock().map_err(|e| e.to_string())?;
        store.load_cookies().unwrap_or_default()
    };

    let ctx = VariableContext {
        environment: env_vars,
        ..Default::default()
    };

    let resp = execute_http_request_with_cookies(&request, &ctx, &stored_cookies)
        .await
        .map_err(|e| e.to_string())?;

    if let Ok(store) = state.store.lock() {
        for c in &resp.cookies {
            let _ = store.upsert_cookie(c.clone());
        }
        if let Some(ws_id) = workspace_id {
            let _ = store.append_history(HistoryEntry {
                id: Uuid::new_v4().to_string(),
                workspace_id: ws_id,
                method: request.method.clone(),
                url: resp.resolved_url.clone(),
                status: resp.status,
                duration_ms: resp.timing.total_ms,
                size_bytes: resp.size_bytes,
                timestamp: Utc::now(),
                request,
            });
        }
    }

    Ok(resp)
}

#[tauri::command]
pub async fn introspect_graphql(
    request: RequestItem,
    env_vars: HashMap<String, String>,
) -> Result<GraphQLIntrospectionResult, String> {
    let ctx = VariableContext {
        environment: env_vars,
        ..Default::default()
    };
    introspect_schema(request, &ctx)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn fetch_oauth2_access_token(
    input: OAuth2TokenRequest,
) -> Result<OAuth2TokenResponse, String> {
    fetch_oauth2_token(&input).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn connect_ws(
    state: State<'_, AppState>,
    connection_id: String,
    url: String,
) -> Result<(), String> {
    state
        .realtime
        .connect_ws(connection_id, url)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn send_ws(
    state: State<'_, AppState>,
    connection_id: String,
    payload: String,
    is_binary: bool,
) -> Result<(), String> {
    state
        .realtime
        .send_ws(&connection_id, payload, is_binary)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn disconnect_ws(state: State<'_, AppState>, connection_id: String) {
    state.realtime.disconnect_ws(&connection_id);
}

#[tauri::command]
pub async fn connect_sse(
    state: State<'_, AppState>,
    connection_id: String,
    url: String,
    headers: Vec<KeyValue>,
    verify_ssl: bool,
) -> Result<(), String> {
    state
        .realtime
        .connect_sse(connection_id, url, headers, verify_ssl)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn disconnect_sse(state: State<'_, AppState>, connection_id: String) {
    state.realtime.disconnect_sse(&connection_id);
}
