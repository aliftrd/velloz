mod commands;
mod menu;
mod state;

use commands::{automation, integrations, requests, storage};
use state::AppState;
use std::sync::Mutex;
use tauri::{Emitter, Manager};
use velloz_core::events;
use velloz_core::mcpserver::McpServerManager;
use velloz_core::mockserver::MockServerManager;
use velloz_core::realtime::RealtimeManager;
use velloz_core::runner::CollectionRunner;
use velloz_core::storage::LocalStore;
use velloz_core::teamsync::coordinator::{
    TeamSyncRuntime, TeamSyncState, keychain_account, load_device_token,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let menu = menu::build_app_menu(app.handle())?;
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

            let team_sync = TeamSyncRuntime::new();
            if let Ok(workspaces) = store.list_workspaces() {
                for ws in workspaces {
                    let sync_state: TeamSyncState =
                        store.load_sync_state(&ws.id).unwrap_or_default();
                    if sync_state.provider.as_deref() == Some("firebase") {
                        let fb_cfg = integrations::embedded_firebase_config();
                        if fb_cfg.is_configured() {
                            if let (Some(remote_id), Some(uid)) =
                                (sync_state.remote_workspace_id, sync_state.member_id)
                            {
                                let member_name = sync_state
                                    .member_name
                                    .unwrap_or_else(|| "Member".into());
                                let ts_tok = team_sync.clone();
                                let app_sync = app.handle().clone();
                                let app_pres = app.handle().clone();
                                team_sync.start_firebase(
                                    store.clone(),
                                    ws.id,
                                    fb_cfg.database_url,
                                    remote_id,
                                    uid,
                                    member_name,
                                    move || {
                                        let ts = ts_tok.clone();
                                        Box::pin(async move {
                                            let (_, _, tok, _, _) =
                                                integrations::get_firebase_auth_tuple(&ts).await?;
                                            Ok(tok)
                                        })
                                    },
                                    move |ev| {
                                        let _ = app_sync.emit(events::SYNC_EVENT, ev);
                                    },
                                    move |list| {
                                        let _ = app_pres.emit(events::TEAM_PRESENCE, list);
                                    },
                                );
                                break;
                            }
                        }
                    } else if !sync_state.server_url.trim().is_empty() {
                        let acct = keychain_account(&ws.id, &sync_state.server_url);
                        if let Ok(Some(token)) = load_device_token(&acct) {
                            let app_sync = app.handle().clone();
                            let app_pres = app.handle().clone();
                            team_sync.start(
                                store.clone(),
                                ws.id,
                                sync_state.server_url,
                                token,
                                move |ev| {
                                    let _ = app_sync.emit(events::SYNC_EVENT, ev);
                                },
                                move |list| {
                                    let _ = app_pres.emit(events::TEAM_PRESENCE, list);
                                },
                            );
                            break;
                        }
                    }
                }
            }

            let (watch_tx, mut watch_rx) = tokio::sync::mpsc::unbounded_channel::<()>();
            let app_watch = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                while watch_rx.recv().await.is_some() {
                    tokio::time::sleep(std::time::Duration::from_millis(300)).await;
                    while watch_rx.try_recv().is_ok() {}
                    let _ = app_watch.emit(events::STORE_CHANGED, ());
                }
            });
            let store_watcher = store
                .watch_changes(move || {
                    let _ = watch_tx.send(());
                })
                .ok()
                .map(|w| Box::new(w) as Box<dyn std::any::Any + Send + Sync>);

            app.manage(AppState {
                store: Mutex::new(store),
                runner,
                mocks,
                realtime,
                mcp,
                team_sync,
                _store_watcher: store_watcher,
            });
            Ok(())
        })
        .on_menu_event(menu::handle_menu_event)
        .invoke_handler(tauri::generate_handler![
            // Storage & workspace commands
            storage::list_workspaces,
            storage::create_workspace,
            storage::rename_workspace,
            storage::delete_workspace,
            storage::list_collections,
            storage::save_collection,
            storage::delete_collection,
            storage::export_collection_postman,
            storage::export_collection_openapi,
            storage::write_text_file,
            storage::list_environments,
            storage::save_environment,
            storage::delete_environment,
            storage::export_environment_postman,
            storage::load_globals,
            storage::save_globals,
            storage::list_cookies,
            storage::upsert_cookie,
            storage::delete_cookie,
            storage::clear_cookies,
            storage::list_history,
            storage::delete_history_entry,
            storage::clear_history,
            storage::load_session,
            storage::save_session,
            storage::load_flows,
            storage::save_flow,
            storage::delete_flow,
            // Request & realtime commands
            requests::send_http_request,
            requests::introspect_graphql,
            requests::fetch_oauth2_access_token,
            requests::connect_ws,
            requests::send_ws,
            requests::disconnect_ws,
            requests::connect_sse,
            requests::disconnect_sse,
            // Codegen, importer, runner & mock commands
            automation::generate_code_snippet,
            automation::import_curl_command,
            automation::import_postman_collection_json,
            automation::import_postman_environment_json,
            automation::import_openapi_spec,
            automation::run_collection,
            automation::stop_collection_run,
            automation::list_collection_runs,
            automation::list_mock_servers,
            automation::save_mock_server,
            automation::start_mock_server,
            automation::stop_mock_server,
            automation::delete_mock_server,
            // MCP, team sync, Git folder, OTA & window commands
            integrations::get_mcp_status,
            integrations::start_mcp_server,
            integrations::stop_mcp_server,
            integrations::team_get_status,
            integrations::firebase_create_team,
            integrations::firebase_join_team,
            integrations::team_setup_owner,
            integrations::team_join,
            integrations::team_disconnect,
            integrations::team_create_invite,
            integrations::team_list_invites,
            integrations::team_revoke_invite,
            integrations::team_list_members,
            integrations::team_revoke_member,
            integrations::team_sync_now,
            integrations::team_resolve_conflict,
            integrations::team_send_presence,
            integrations::google_auth_get_state,
            integrations::google_auth_login,
            integrations::google_auth_logout,
            integrations::export_workspace_git_folder,
            integrations::import_workspace_git_folder,
            integrations::check_ota_update,
            integrations::set_always_on_top,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Velloz desktop application");
}
