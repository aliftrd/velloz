use crate::models::{
    AppSettings, Collection, CookieItem, EnvVariable, Environment, FlowDocument, HistoryEntry,
    McpSettings, MockServerConfig, RunnerSummary, WorkbenchSession, Workspace,
};
use anyhow::{Context, Result};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Serialize, de::DeserializeOwned};
use std::fs;
use std::path::{Path, PathBuf};

/// Local JSON file-backed persistence store inside OS app data directory.
#[derive(Debug, Clone)]
pub struct LocalStore {
    root: PathBuf,
}

impl LocalStore {
    pub fn open_default() -> Result<Self> {
        let base = std::env::var_os("VELLOZ_DATA_DIR")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                dirs::data_dir()
                    .unwrap_or_else(|| PathBuf::from("."))
                    .join("velloz")
            });
        Self::open_at(base)
    }

    pub fn open_at(root: impl Into<PathBuf>) -> Result<Self> {
        let root = root.into();
        fs::create_dir_all(&root).with_context(|| format!("create store dir {:?}", root))?;
        Ok(Self { root })
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    fn read_json<T: DeserializeOwned + Default>(&self, rel: &str) -> Result<T> {
        let path = self.root.join(rel);
        if !path.exists() {
            return Ok(T::default());
        }
        let raw = fs::read_to_string(&path).with_context(|| format!("read {:?}", path))?;
        let parsed = serde_json::from_str(&raw).with_context(|| format!("parse {:?}", path))?;
        Ok(parsed)
    }

    fn write_json<T: Serialize>(&self, rel: &str, value: &T) -> Result<()> {
        let path = self.root.join(rel);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let raw = serde_json::to_string_pretty(value)?;
        fs::write(&path, raw).with_context(|| format!("write {:?}", path))?;
        Ok(())
    }

    pub fn list_workspaces(&self) -> Result<Vec<Workspace>> {
        let mut workspaces: Vec<Workspace> = self.read_json("workspaces.json")?;
        if workspaces.is_empty() {
            let default_ws = Workspace::new("Personal Workspace");
            workspaces.push(default_ws);
            self.write_json("workspaces.json", &workspaces)?;
        }
        Ok(workspaces)
    }

    pub fn save_workspaces(&self, workspaces: &[Workspace]) -> Result<()> {
        self.write_json("workspaces.json", &workspaces)
    }

    pub fn rename_workspace(&self, workspace_id: &str, name: &str) -> Result<Workspace> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            anyhow::bail!("Workspace name cannot be empty");
        }
        let mut workspaces = self.list_workspaces()?;
        let ws = workspaces
            .iter_mut()
            .find(|w| w.id == workspace_id)
            .ok_or_else(|| anyhow::anyhow!("Workspace not found"))?;
        ws.name = trimmed.to_string();
        ws.revision += 1;
        let updated = ws.clone();
        self.save_workspaces(&workspaces)?;
        Ok(updated)
    }

    pub fn delete_workspace(&self, workspace_id: &str) -> Result<()> {
        let mut workspaces = self.list_workspaces()?;
        if workspaces.len() <= 1 {
            anyhow::bail!("At least 1 active workspace is required");
        }
        workspaces.retain(|w| w.id != workspace_id);
        self.save_workspaces(&workspaces)?;
        let ws_dir = self.root.join("workspaces").join(workspace_id);
        if ws_dir.exists() {
            let _ = fs::remove_dir_all(ws_dir);
        }
        Ok(())
    }

    pub fn list_collections(&self, workspace_id: &str) -> Result<Vec<Collection>> {
        self.read_json(&format!("workspaces/{workspace_id}/collections.json"))
    }

    pub fn get_collection(&self, workspace_id: &str, collection_id: &str) -> Result<Option<Collection>> {
        let cols = self.list_collections(workspace_id)?;
        Ok(cols.into_iter().find(|c| c.id == collection_id))
    }

    pub fn upsert_collection(&self, collection: Collection) -> Result<Collection> {
        let mut cols = self.list_collections(&collection.workspace_id)?;
        if let Some(existing) = cols.iter_mut().find(|c| c.id == collection.id) {
            *existing = collection.clone();
        } else {
            cols.push(collection.clone());
        }
        self.save_collections(&collection.workspace_id, &cols)?;
        Ok(collection)
    }

    pub fn delete_collection(&self, workspace_id: &str, collection_id: &str) -> Result<()> {
        let mut cols = self.list_collections(workspace_id)?;
        cols.retain(|c| c.id != collection_id);
        self.save_collections(workspace_id, &cols)
    }

    pub fn save_collections(&self, workspace_id: &str, collections: &[Collection]) -> Result<()> {
        self.write_json(
            &format!("workspaces/{workspace_id}/collections.json"),
            &collections,
        )
    }

    pub fn list_flows(&self, workspace_id: &str) -> Result<Vec<FlowDocument>> {
        self.read_json(&format!("workspaces/{workspace_id}/flows.json"))
    }

    pub fn upsert_flow(&self, flow: FlowDocument) -> Result<FlowDocument> {
        let mut flows = self.list_flows(&flow.workspace_id)?;
        if let Some(existing) = flows.iter_mut().find(|f| f.id == flow.id) {
            *existing = flow.clone();
        } else {
            flows.push(flow.clone());
        }
        self.save_flows(&flow.workspace_id, &flows)?;
        Ok(flow)
    }

    pub fn delete_flow(&self, workspace_id: &str, flow_id: &str) -> Result<()> {
        let mut flows = self.list_flows(workspace_id)?;
        flows.retain(|f| f.id != flow_id);
        self.save_flows(workspace_id, &flows)
    }

    pub fn save_flows(&self, workspace_id: &str, flows: &[FlowDocument]) -> Result<()> {
        self.write_json(&format!("workspaces/{workspace_id}/flows.json"), &flows)
    }

    pub fn list_environments(&self, workspace_id: &str) -> Result<Vec<Environment>> {
        self.read_json(&format!("workspaces/{workspace_id}/environments.json"))
    }

    pub fn upsert_environment(&self, env: Environment) -> Result<Environment> {
        let mut envs = self.list_environments(&env.workspace_id)?;
        if let Some(existing) = envs.iter_mut().find(|e| e.id == env.id) {
            *existing = env.clone();
        } else {
            envs.push(env.clone());
        }
        self.save_environments(&env.workspace_id, &envs)?;
        Ok(env)
    }

    pub fn delete_environment(&self, workspace_id: &str, env_id: &str) -> Result<()> {
        let mut envs = self.list_environments(workspace_id)?;
        envs.retain(|e| e.id != env_id);
        self.save_environments(workspace_id, &envs)
    }

    pub fn save_environments(&self, workspace_id: &str, envs: &[Environment]) -> Result<()> {
        self.write_json(
            &format!("workspaces/{workspace_id}/environments.json"),
            &envs,
        )
    }

    pub fn load_globals(&self, workspace_id: &str) -> Result<Vec<EnvVariable>> {
        self.read_json(&format!("workspaces/{workspace_id}/globals.json"))
    }

    pub fn save_globals(&self, workspace_id: &str, globals: &[EnvVariable]) -> Result<()> {
        self.write_json(&format!("workspaces/{workspace_id}/globals.json"), &globals)
    }

    pub fn load_cookies(&self) -> Result<Vec<CookieItem>> {
        self.read_json("cookies.json")
    }

    pub fn save_cookies(&self, cookies: &[CookieItem]) -> Result<()> {
        self.write_json("cookies.json", &cookies)
    }

    pub fn upsert_cookie(&self, cookie: CookieItem) -> Result<Vec<CookieItem>> {
        let mut cookies = self.load_cookies()?;
        if let Some(existing) = cookies.iter_mut().find(|c| {
            c.id == cookie.id
                || (c.domain.eq_ignore_ascii_case(&cookie.domain)
                    && c.path == cookie.path
                    && c.name == cookie.name)
        }) {
            *existing = cookie;
        } else {
            cookies.push(cookie);
        }
        self.save_cookies(&cookies)?;
        Ok(cookies)
    }

    pub fn delete_cookie(&self, cookie_id: &str) -> Result<Vec<CookieItem>> {
        let mut cookies = self.load_cookies()?;
        cookies.retain(|c| c.id != cookie_id);
        self.save_cookies(&cookies)?;
        Ok(cookies)
    }

    pub fn load_history(&self, workspace_id: &str) -> Result<Vec<HistoryEntry>> {
        self.read_json(&format!("workspaces/{workspace_id}/history.json"))
    }

    pub fn append_history(&self, entry: HistoryEntry) -> Result<()> {
        let mut items = self.load_history(&entry.workspace_id)?;
        items.insert(0, entry.clone());
        items.truncate(200);
        self.save_history(&entry.workspace_id, &items)
    }

    pub fn delete_history_entry(&self, workspace_id: &str, entry_id: &str) -> Result<()> {
        let mut items = self.load_history(workspace_id)?;
        items.retain(|h| h.id != entry_id);
        self.save_history(workspace_id, &items)
    }

    pub fn clear_history(&self, workspace_id: &str) -> Result<()> {
        self.save_history(workspace_id, &[])
    }

    pub fn save_history(&self, workspace_id: &str, history: &[HistoryEntry]) -> Result<()> {
        self.write_json(&format!("workspaces/{workspace_id}/history.json"), &history)
    }

    pub fn load_mocks(&self, workspace_id: &str) -> Result<Vec<MockServerConfig>> {
        self.read_json(&format!("workspaces/{workspace_id}/mocks.json"))
    }

    pub fn upsert_mock(&self, cfg: MockServerConfig) -> Result<MockServerConfig> {
        let mut mocks = self.load_mocks(&cfg.workspace_id)?;
        if let Some(existing) = mocks.iter_mut().find(|m| m.id == cfg.id) {
            *existing = cfg.clone();
        } else {
            mocks.push(cfg.clone());
        }
        self.save_mocks(&cfg.workspace_id, &mocks)?;
        Ok(cfg)
    }

    pub fn delete_mock(&self, workspace_id: &str, mock_id: &str) -> Result<()> {
        let mut mocks = self.load_mocks(workspace_id)?;
        mocks.retain(|m| m.id != mock_id);
        self.save_mocks(workspace_id, &mocks)
    }

    pub fn save_mocks(&self, workspace_id: &str, mocks: &[MockServerConfig]) -> Result<()> {
        self.write_json(&format!("workspaces/{workspace_id}/mocks.json"), &mocks)
    }

    pub fn load_collection_runs(&self, workspace_id: &str) -> Result<Vec<RunnerSummary>> {
        self.read_json(&format!("workspaces/{workspace_id}/runs.json"))
    }

    pub fn append_collection_run(&self, summary: RunnerSummary) -> Result<()> {
        let mut runs = self.load_collection_runs(&summary.workspace_id)?;
        runs.insert(0, summary.clone());
        runs.truncate(100);
        self.write_json(&format!("workspaces/{}/runs.json", summary.workspace_id), &runs)
    }

    pub fn load_session(&self, workspace_id: &str) -> Result<WorkbenchSession> {
        let mut session: WorkbenchSession =
            self.read_json(&format!("workspaces/{workspace_id}/session.json"))?;
        if session.workspace_id.is_empty() {
            session.workspace_id = workspace_id.to_string();
        }
        Ok(session)
    }

    pub fn save_session(&self, session: &WorkbenchSession) -> Result<()> {
        self.write_json(
            &format!("workspaces/{}/session.json", session.workspace_id),
            session,
        )
    }

    pub fn load_settings(&self) -> Result<AppSettings> {
        self.read_json("settings.json")
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<()> {
        self.write_json("settings.json", settings)
    }

    pub fn load_mcp_settings(&self) -> Result<McpSettings> {
        self.read_json("mcp.json")
    }

    pub fn save_mcp_settings(&self, settings: &McpSettings) -> Result<()> {
        self.write_json("mcp.json", settings)
    }

    pub fn load_sync_state<T: DeserializeOwned + Default>(&self, workspace_id: &str) -> Result<T> {
        self.read_json(&format!("workspaces/{workspace_id}/sync_state.json"))
    }

    pub fn save_sync_state<T: Serialize>(&self, workspace_id: &str, state: &T) -> Result<()> {
        self.write_json(&format!("workspaces/{workspace_id}/sync_state.json"), state)
    }

    /// Watches workspace JSON files so external changes auto-reload the UI.
    pub fn watch_changes<F>(&self, on_change: F) -> Result<RecommendedWatcher>
    where
        F: Fn() + Send + 'static,
    {
        let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            let Ok(ev) = res else { return };
            let relevant = ev.paths.iter().any(|p| {
                matches!(
                    p.file_name().and_then(|n| n.to_str()),
                    Some(
                        "workspaces.json"
                            | "collections.json"
                            | "environments.json"
                            | "globals.json"
                            | "flows.json"
                            | "mocks.json"
                            | "cookies.json"
                    )
                )
            });
            if relevant {
                on_change();
            }
        })?;
        watcher.watch(&self.root, RecursiveMode::Recursive)?;
        Ok(watcher)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::SidebarView;
    use uuid::Uuid;

    #[test]
    fn persists_workspaces_and_workbench_session_tree_state() {
        let dir = std::env::temp_dir().join(format!("velloz-store-test-{}", Uuid::new_v4()));
        let store = LocalStore::open_at(&dir).unwrap();

        let workspaces = store.list_workspaces().unwrap();
        assert_eq!(workspaces.len(), 1);
        let ws_id = workspaces[0].id.clone();

        let session = WorkbenchSession {
            workspace_id: ws_id.clone(),
            tabs: vec![],
            active_tab_id: None,
            active_sidebar_view: SidebarView::Collections,
            expanded_cols: vec!["col-1".into()],
            expanded_folders: vec!["folder-1".into()],
        };
        store.save_session(&session).unwrap();

        let loaded = store.load_session(&ws_id).unwrap();
        assert_eq!(loaded.expanded_cols, vec!["col-1"]);
        assert_eq!(loaded.expanded_folders, vec!["folder-1"]);
        assert_eq!(loaded.active_sidebar_view, SidebarView::Collections);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn renames_and_deletes_workspaces() {
        let dir = std::env::temp_dir().join(format!("velloz-ws-test-{}", Uuid::new_v4()));
        let store = LocalStore::open_at(&dir).unwrap();

        let mut workspaces = store.list_workspaces().unwrap();
        let ws1_id = workspaces[0].id.clone();
        let ws2 = Workspace::new("Staging");
        let ws2_id = ws2.id.clone();
        workspaces.push(ws2);
        store.save_workspaces(&workspaces).unwrap();

        let renamed = store.rename_workspace(&ws1_id, "Core Team").unwrap();
        assert_eq!(renamed.name, "Core Team");
        assert_eq!(renamed.revision, 2);

        let after_rename = store.list_workspaces().unwrap();
        assert_eq!(after_rename[0].name, "Core Team");

        store.delete_workspace(&ws2_id).unwrap();
        assert_eq!(store.list_workspaces().unwrap().len(), 1);

        // Reject empty name
        assert!(store.rename_workspace(&ws1_id, "   ").is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn persists_updates_and_deletes_flows() {
        use crate::models::{
            BodyConfig, FlowDocument, FlowEdge, FlowNode, FlowNodeConfig, FlowNodeKind,
            FlowViewport, HttpMethod, KeyValue, RequestItem,
        };

        let dir = std::env::temp_dir().join(format!("velloz-flow-test-{}", Uuid::new_v4()));
        let store = LocalStore::open_at(&dir).unwrap();
        let ws_id = store.list_workspaces().unwrap()[0].id.clone();

        assert!(store.list_flows(&ws_id).unwrap().is_empty());

        let mut inline_req = RequestItem::new("Overridden Login", HttpMethod::Post, "https://api.example.com/login");
        inline_req.params.push(KeyValue {
            id: "p1".into(),
            key: "tenant".into(),
            value: "acme".into(),
            initial_value: String::new(),
            description: None,
            enabled: true,
            is_file: false,
            file_path: None,
        });
        inline_req.body = BodyConfig::Raw {
            language: "json".into(),
            content: r#"{"email":"pingo@velloz.dev"}"#.into(),
        };

        let mut flow = FlowDocument {
            id: "flow-1".into(),
            workspace_id: ws_id.clone(),
            name: "Auth Flow".into(),
            viewport: FlowViewport::default(),
            nodes: vec![
                FlowNode {
                    id: "n1".into(),
                    kind: FlowNodeKind::Start,
                    title: "Start".into(),
                    x: 80.0,
                    y: 120.0,
                    config: FlowNodeConfig::default(),
                },
                FlowNode {
                    id: "n2".into(),
                    kind: FlowNodeKind::Request,
                    title: "Login".into(),
                    x: 340.0,
                    y: 120.0,
                    config: FlowNodeConfig {
                        inline_request: Some(inline_req),
                        ..FlowNodeConfig::default()
                    },
                },
            ],
            edges: vec![FlowEdge {
                id: "e1".into(),
                source_node_id: "n1".into(),
                source_port: "out".into(),
                target_node_id: "n2".into(),
                target_port: "in".into(),
                label: None,
            }],
            sync_extracted_to_env: false,
            updated_at: "2026-12-23T00:00:00Z".into(),
        };

        store.upsert_flow(flow.clone()).unwrap();
        let loaded = store.list_flows(&ws_id).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].nodes.len(), 2);
        assert_eq!(loaded[0].edges.len(), 1);
        let saved_inline = loaded[0].nodes[1]
            .config
            .inline_request
            .as_ref()
            .expect("inline_request must persist");
        assert_eq!(saved_inline.params[0].key, "tenant");
        assert_eq!(saved_inline.params[0].value, "acme");

        flow.name = "Auth Flow v2".into();
        store.upsert_flow(flow).unwrap();
        assert_eq!(store.list_flows(&ws_id).unwrap()[0].name, "Auth Flow v2");

        store.delete_flow(&ws_id, "flow-1").unwrap();
        assert!(store.list_flows(&ws_id).unwrap().is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn watches_external_workspace_file_changes() {
        use std::sync::mpsc;
        use std::time::Duration;

        let dir = std::env::temp_dir().join(format!("velloz-watch-test-{}", Uuid::new_v4()));
        let store = LocalStore::open_at(&dir).unwrap();
        let ws_id = store.list_workspaces().unwrap()[0].id.clone();

        let (tx, rx) = mpsc::channel::<()>();
        let _watcher = store
            .watch_changes(move || {
                let _ = tx.send(());
            })
            .unwrap();

        let col = Collection::new(&ws_id, "External");
        store.upsert_collection(col).unwrap();

        assert!(
            rx.recv_timeout(Duration::from_secs(3)).is_ok(),
            "store watcher must fire when collections.json changes"
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
