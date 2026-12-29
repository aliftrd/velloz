use crate::state::AppState;
use tauri::State;
use velloz_core::importer::{
    OpenApiExportResult, export_openapi_30, export_postman_environment, export_postman_v21,
};
use velloz_core::models::{
    Collection, CookieItem, EnvVariable, Environment, FlowDocument, HistoryEntry, WorkbenchSession,
    Workspace,
};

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
    state: State<'_, AppState>,
    collection: Collection,
) -> Result<Collection, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_collection(collection).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_collection(
    state: State<'_, AppState>,
    workspace_id: String,
    collection_id: String,
) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .delete_collection(&workspace_id, &collection_id)
        .map_err(|e| e.to_string())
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
    state: State<'_, AppState>,
    environment: Environment,
) -> Result<Environment, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .upsert_environment(environment)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_environment(
    state: State<'_, AppState>,
    workspace_id: String,
    environment_id: String,
) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .delete_environment(&workspace_id, &environment_id)
        .map_err(|e| e.to_string())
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
