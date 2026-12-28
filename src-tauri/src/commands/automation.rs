use crate::state::AppState;
use std::collections::HashMap;
use tauri::State;
use velloz_core::codegen::{CodegenTarget, generate_snippet};
use velloz_core::importer::{
    import_curl, import_openapi, import_postman_collection, import_postman_environment,
};
use velloz_core::models::{
    Collection, Environment, MockServerConfig, MockServerStatus, RequestItem, RunnerSummary,
};
use velloz_core::runner::RunOptions;
use velloz_core::vars::VariableContext;

#[tauri::command]
pub fn generate_code_snippet(
    request: RequestItem,
    target: String,
    env_vars: HashMap<String, String>,
) -> Result<String, String> {
    let tgt = CodegenTarget::from_name(&target).map_err(|e| e.to_string())?;
    let ctx = VariableContext {
        environment: env_vars,
        ..Default::default()
    };
    Ok(generate_snippet(&request, &ctx, tgt))
}

#[tauri::command]
pub fn import_curl_command(command: String) -> Result<RequestItem, String> {
    import_curl(&command).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_postman_collection_json(
    state: State<'_, AppState>,
    workspace_id: String,
    raw_json: String,
) -> Result<Collection, String> {
    let col = import_postman_collection(&workspace_id, &raw_json).map_err(|e| e.to_string())?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_collection(col).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_postman_environment_json(
    state: State<'_, AppState>,
    workspace_id: String,
    raw_json: String,
) -> Result<Environment, String> {
    let env = import_postman_environment(&workspace_id, &raw_json).map_err(|e| e.to_string())?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_environment(env).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_openapi_spec(
    state: State<'_, AppState>,
    workspace_id: String,
    raw_spec: String,
) -> Result<Collection, String> {
    let col = import_openapi(&workspace_id, &raw_spec).map_err(|e| e.to_string())?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_collection(col).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn run_collection(
    state: State<'_, AppState>,
    options: RunOptions,
) -> Result<RunnerSummary, String> {
    state.runner.run(options).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn stop_collection_run(state: State<'_, AppState>, run_id: String) -> bool {
    state.runner.stop(&run_id)
}

#[tauri::command]
pub fn list_collection_runs(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<RunnerSummary>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .load_collection_runs(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_mock_servers(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<MockServerStatus>, String> {
    state.mocks.list(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_mock_server(
    state: State<'_, AppState>,
    config: MockServerConfig,
) -> Result<MockServerConfig, String> {
    state.mocks.save(config).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn start_mock_server(
    state: State<'_, AppState>,
    config: MockServerConfig,
) -> Result<MockServerStatus, String> {
    state.mocks.start(config).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn stop_mock_server(state: State<'_, AppState>, mock_id: String) {
    state.mocks.stop(&mock_id);
}

#[tauri::command]
pub fn delete_mock_server(
    state: State<'_, AppState>,
    workspace_id: String,
    mock_id: String,
) -> Result<(), String> {
    state
        .mocks
        .delete(&workspace_id, &mock_id)
        .map_err(|e| e.to_string())
}
