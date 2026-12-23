use chrono::Utc;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;
use velloz_core::ai::{AiAssistantInput, AiAssistantResult, run_assistant};
use velloz_core::codegen::{CodegenTarget, generate_snippet};
use velloz_core::events;
use velloz_core::firebase::generate_security_rules;
use velloz_core::gitfolder::sync::{export_to_git_folder, import_from_git_folder};
use velloz_core::httpclient::engine::execute_http_request_with_cookies;
use velloz_core::httpclient::graphql::introspect_schema;
use velloz_core::httpclient::oauth2::{OAuth2TokenRequest, OAuth2TokenResponse, fetch_oauth2_token};
use velloz_core::importer::{
    export_postman_environment, export_postman_v21, import_curl, import_openapi,
    import_postman_collection, import_postman_environment,
};
use velloz_core::mcpserver::{McpServerManager, McpServerStatus};
use velloz_core::mockserver::MockServerManager;
use velloz_core::models::{
    Collection, CookieItem, EnvVariable, Environment, GraphQLIntrospectionResult, HistoryEntry,
    HttpResponse, KeyValue, McpSettings, MockServerConfig, MockServerStatus, RequestItem,
    RunnerSummary, WorkbenchSession, Workspace,
};
use velloz_core::ota::{OtaUpdateInfo, check_for_update};
use velloz_core::realtime::RealtimeManager;
use velloz_core::runner::{CollectionRunner, RunOptions};
use velloz_core::storage::LocalStore;
use velloz_core::teamserver::{LocalTeamServerStatus, TeamServerManager};
use velloz_core::vars::VariableContext;

pub struct AppState {
    pub store: Mutex<LocalStore>,
    pub runner: CollectionRunner,
    pub mocks: MockServerManager,
    pub realtime: RealtimeManager,
    pub mcp: McpServerManager,
    pub team_server: TeamServerManager,
}

#[tauri::command]
fn list_workspaces(state: State<'_, AppState>) -> Result<Vec<Workspace>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.list_workspaces().map_err(|e| e.to_string())
}

#[tauri::command]
fn create_workspace(state: State<'_, AppState>, name: String) -> Result<Workspace, String> {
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
fn delete_workspace(state: State<'_, AppState>, workspace_id: String) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .delete_workspace(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_collections(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<Collection>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .list_collections(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_collection(
    state: State<'_, AppState>,
    collection: Collection,
) -> Result<Collection, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_collection(collection).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_collection(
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
fn export_collection_postman(collection: Collection) -> Result<String, String> {
    export_postman_v21(&collection).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_environments(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<Environment>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .list_environments(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_environment(
    state: State<'_, AppState>,
    environment: Environment,
) -> Result<Environment, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .upsert_environment(environment)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_environment(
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
fn export_environment_postman(environment: Environment) -> Result<String, String> {
    export_postman_environment(&environment).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_globals(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<EnvVariable>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.load_globals(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_globals(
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
fn list_cookies(state: State<'_, AppState>) -> Result<Vec<CookieItem>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.load_cookies().map_err(|e| e.to_string())
}

#[tauri::command]
fn upsert_cookie(state: State<'_, AppState>, cookie: CookieItem) -> Result<Vec<CookieItem>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_cookie(cookie).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_cookie(state: State<'_, AppState>, cookie_id: String) -> Result<Vec<CookieItem>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.delete_cookie(&cookie_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_cookies(state: State<'_, AppState>) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.save_cookies(&[]).map_err(|e| e.to_string())
}

#[tauri::command]
fn list_history(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<HistoryEntry>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.load_history(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_history_entry(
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
fn clear_history(state: State<'_, AppState>, workspace_id: String) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.clear_history(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_session(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<WorkbenchSession, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.load_session(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_session(state: State<'_, AppState>, session: WorkbenchSession) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.save_session(&session).map_err(|e| e.to_string())
}

#[tauri::command]
async fn send_http_request(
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
async fn introspect_graphql(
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
async fn fetch_oauth2_access_token(
    input: OAuth2TokenRequest,
) -> Result<OAuth2TokenResponse, String> {
    fetch_oauth2_token(&input).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn generate_code_snippet(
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
fn import_curl_command(command: String) -> Result<RequestItem, String> {
    import_curl(&command).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_postman_collection_json(
    state: State<'_, AppState>,
    workspace_id: String,
    raw_json: String,
) -> Result<Collection, String> {
    let col = import_postman_collection(&workspace_id, &raw_json).map_err(|e| e.to_string())?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_collection(col).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_postman_environment_json(
    state: State<'_, AppState>,
    workspace_id: String,
    raw_json: String,
) -> Result<Environment, String> {
    let env = import_postman_environment(&workspace_id, &raw_json).map_err(|e| e.to_string())?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_environment(env).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_openapi_spec(
    state: State<'_, AppState>,
    workspace_id: String,
    raw_spec: String,
) -> Result<Collection, String> {
    let col = import_openapi(&workspace_id, &raw_spec).map_err(|e| e.to_string())?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store.upsert_collection(col).map_err(|e| e.to_string())
}

#[tauri::command]
async fn run_collection(
    state: State<'_, AppState>,
    options: RunOptions,
) -> Result<RunnerSummary, String> {
    state.runner.run(options).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn stop_collection_run(state: State<'_, AppState>, run_id: String) -> bool {
    state.runner.stop(&run_id)
}

#[tauri::command]
fn list_collection_runs(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<RunnerSummary>, String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    store
        .load_collection_runs(&workspace_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_mock_servers(
    state: State<'_, AppState>,
    workspace_id: String,
) -> Result<Vec<MockServerStatus>, String> {
    state.mocks.list(&workspace_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn start_mock_server(
    state: State<'_, AppState>,
    config: MockServerConfig,
) -> Result<MockServerStatus, String> {
    state.mocks.start(config).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn stop_mock_server(state: State<'_, AppState>, mock_id: String) {
    state.mocks.stop(&mock_id);
}

#[tauri::command]
fn delete_mock_server(
    state: State<'_, AppState>,
    workspace_id: String,
    mock_id: String,
) -> Result<(), String> {
    state
        .mocks
        .delete(&workspace_id, &mock_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn connect_ws(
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
fn send_ws(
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
fn disconnect_ws(state: State<'_, AppState>, connection_id: String) {
    state.realtime.disconnect_ws(&connection_id);
}

#[tauri::command]
async fn connect_sse(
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
fn disconnect_sse(state: State<'_, AppState>, connection_id: String) {
    state.realtime.disconnect_sse(&connection_id);
}

#[tauri::command]
async fn run_postbot_assistant(input: AiAssistantInput) -> Result<AiAssistantResult, String> {
    Ok(run_assistant(input).await)
}

#[tauri::command]
fn get_mcp_status(state: State<'_, AppState>) -> McpServerStatus {
    state.mcp.status()
}

#[tauri::command]
async fn start_mcp_server(
    state: State<'_, AppState>,
    settings: McpSettings,
) -> Result<McpServerStatus, String> {
    state.mcp.start(settings).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn stop_mcp_server(state: State<'_, AppState>) -> Result<McpServerStatus, String> {
    state.mcp.stop().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_team_server_status(state: State<'_, AppState>) -> LocalTeamServerStatus {
    state.team_server.status()
}

#[tauri::command]
async fn start_team_server(
    state: State<'_, AppState>,
    port: u16,
) -> Result<LocalTeamServerStatus, String> {
    state.team_server.start(port).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn stop_team_server(state: State<'_, AppState>) -> LocalTeamServerStatus {
    state.team_server.stop()
}

#[tauri::command]
fn get_firebase_security_rules() -> String {
    generate_security_rules()
}

#[tauri::command]
fn export_workspace_git_folder(
    state: State<'_, AppState>,
    workspace_id: String,
    repo_root: String,
) -> Result<(), String> {
    let store = state.store.lock().map_err(|e| e.to_string())?;
    let cols = store.list_collections(&workspace_id).map_err(|e| e.to_string())?;
    let envs = store.list_environments(&workspace_id).map_err(|e| e.to_string())?;
    export_to_git_folder(&PathBuf::from(repo_root), &cols, &envs).map_err(|e| e.to_string())
}

#[tauri::command]
fn import_workspace_git_folder(
    state: State<'_, AppState>,
    workspace_id: String,
    repo_root: String,
) -> Result<(usize, usize), String> {
    let (cols, envs) = import_from_git_folder(&PathBuf::from(repo_root)).map_err(|e| e.to_string())?;
    let store = state.store.lock().map_err(|e| e.to_string())?;
    for mut c in cols.clone() {
        c.workspace_id = workspace_id.clone();
        store.upsert_collection(c).map_err(|e| e.to_string())?;
    }
    for mut e in envs.clone() {
        e.workspace_id = workspace_id.clone();
        store.upsert_environment(e).map_err(|e| e.to_string())?;
    }
    Ok((cols.len(), envs.len()))
}

#[tauri::command]
async fn check_ota_update(
    github_repo: Option<String>,
    custom_manifest_url: Option<String>,
) -> Result<OtaUpdateInfo, String> {
    check_for_update(github_repo.as_deref(), custom_manifest_url.as_deref())
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_always_on_top(app: AppHandle, always_on_top: bool) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_always_on_top(always_on_top)
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            // Custom desktop menu so Cmd/Ctrl+W closes the active tab instead of the whole app window.
            let new_tab_item = MenuItemBuilder::with_id("new-tab", "New Request Tab")
                .accelerator("CmdOrCtrl+T")
                .build(app)?;
            let close_tab_item = MenuItemBuilder::with_id("close-tab", "Close Tab")
                .accelerator("CmdOrCtrl+W")
                .build(app)?;
            let save_item = MenuItemBuilder::with_id("save-request", "Save Request")
                .accelerator("CmdOrCtrl+S")
                .build(app)?;

            let app_submenu = SubmenuBuilder::new(app, "Velloz")
                .item(&PredefinedMenuItem::about(app, None, None)?)
                .separator()
                .item(&PredefinedMenuItem::hide(app, None)?)
                .item(&PredefinedMenuItem::hide_others(app, None)?)
                .item(&PredefinedMenuItem::show_all(app, None)?)
                .separator()
                .item(&PredefinedMenuItem::quit(app, None)?)
                .build()?;

            let file_submenu = SubmenuBuilder::new(app, "File")
                .item(&new_tab_item)
                .item(&close_tab_item)
                .separator()
                .item(&save_item)
                .build()?;

            let edit_submenu = SubmenuBuilder::new(app, "Edit")
                .item(&PredefinedMenuItem::undo(app, None)?)
                .item(&PredefinedMenuItem::redo(app, None)?)
                .separator()
                .item(&PredefinedMenuItem::cut(app, None)?)
                .item(&PredefinedMenuItem::copy(app, None)?)
                .item(&PredefinedMenuItem::paste(app, None)?)
                .item(&PredefinedMenuItem::select_all(app, None)?)
                .build()?;

            let window_submenu = SubmenuBuilder::new(app, "Window")
                .item(&PredefinedMenuItem::minimize(app, None)?)
                .item(&PredefinedMenuItem::maximize(app, None)?)
                .build()?;

            let menu = MenuBuilder::new(app)
                .item(&app_submenu)
                .item(&file_submenu)
                .item(&edit_submenu)
                .item(&window_submenu)
                .build()?;
            app.set_menu(menu)?;

            let store = LocalStore::open_default().expect("failed to initialize Velloz local store");

            let app_runner = app.handle().clone();
            let runner = CollectionRunner::new(store.clone(), move |ev| {
                let _ = app_runner.emit(events::RUNNER_PROGRESS, ev);
            });

            let app_mock = app.handle().clone();
            let mocks = MockServerManager::new(store.clone(), move |hit| {
                let _ = app_mock.emit(events::MOCK_HIT, hit);
            });

            let app_ws = app.handle().clone();
            let app_sse = app.handle().clone();
            let realtime = RealtimeManager::new(
                move |ev| {
                    let _ = app_ws.emit(events::WS_EVENT, ev);
                },
                move |pkt| {
                    let _ = app_sse.emit(events::SSE_EVENT, pkt);
                },
            );

            let app_mcp = app.handle().clone();
            let mcp = McpServerManager::new(store.clone(), move |log| {
                let _ = app_mcp.emit(events::MCP_CALL, log);
            });

            let team_server = TeamServerManager::new();

            app.manage(AppState {
                store: Mutex::new(store),
                runner,
                mocks,
                realtime,
                mcp,
                team_server,
            });
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "close-tab" => {
                let _ = app.emit("shortcut:close-tab", ());
            }
            "new-tab" => {
                let _ = app.emit("shortcut:new-tab", ());
            }
            "save-request" => {
                let _ = app.emit("shortcut:save", ());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            list_workspaces,
            create_workspace,
            delete_workspace,
            list_collections,
            save_collection,
            delete_collection,
            export_collection_postman,
            list_environments,
            save_environment,
            delete_environment,
            export_environment_postman,
            load_globals,
            save_globals,
            list_cookies,
            upsert_cookie,
            delete_cookie,
            clear_cookies,
            list_history,
            delete_history_entry,
            clear_history,
            load_session,
            save_session,
            send_http_request,
            introspect_graphql,
            fetch_oauth2_access_token,
            generate_code_snippet,
            import_curl_command,
            import_postman_collection_json,
            import_postman_environment_json,
            import_openapi_spec,
            run_collection,
            stop_collection_run,
            list_collection_runs,
            list_mock_servers,
            start_mock_server,
            stop_mock_server,
            delete_mock_server,
            connect_ws,
            send_ws,
            disconnect_ws,
            connect_sse,
            disconnect_sse,
            run_postbot_assistant,
            get_mcp_status,
            start_mcp_server,
            stop_mcp_server,
            get_team_server_status,
            start_team_server,
            stop_team_server,
            get_firebase_security_rules,
            export_workspace_git_folder,
            import_workspace_git_folder,
            check_ota_update,
            set_always_on_top,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Velloz desktop application");
}
