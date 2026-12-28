use crate::models::{Collection, Environment, Folder, RequestItem, Workspace, WorkspaceMode};
use crate::storage::LocalStore;
use crate::storage::secrets::{
    merge_collection_preserve_local, merge_environment_preserve_local,
    merge_folder_preserve_local, merge_request_preserve_local, sanitize_collection_for_sync,
    sanitize_environment_for_sync, sanitize_folder_for_sync, sanitize_request_for_sync,
};
use crate::teamserver::{
    PresenceState, PushItem, SyncConflictInfo, SyncItemRecord, SyncItemType, TeamRole,
};
use anyhow::{Context, Result};
use futures_util::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::{mpsc, watch};
use tokio_tungstenite::tungstenite::Message as WsMessage;

#[derive(Debug, Clone)]
pub struct SyncStatus {
    pub workspace_id: String,
    pub mode: WorkspaceMode,
    pub git_enabled: bool,
    pub remote_enabled: bool,
}

pub fn describe_sync(workspace: &Workspace) -> SyncStatus {
    SyncStatus {
        workspace_id: workspace.id.clone(),
        mode: workspace.mode.clone(),
        git_enabled: matches!(workspace.mode, WorkspaceMode::Git | WorkspaceMode::Hybrid),
        remote_enabled: matches!(workspace.mode, WorkspaceMode::Team | WorkspaceMode::Hybrid),
    }
}

const KEYCHAIN_SERVICE: &str = "velloz-team";

pub fn keychain_account(workspace_id: &str, server_url: &str) -> String {
    format!("{workspace_id}::{}", server_url.trim_end_matches('/'))
}

pub fn store_device_token(account: &str, token: &str) -> Result<()> {
    let entry =
        keyring::Entry::new(KEYCHAIN_SERVICE, account).context("create OS keychain entry")?;
    entry
        .set_password(token)
        .context("save device token to OS keychain")?;
    Ok(())
}

pub fn load_device_token(account: &str) -> Result<Option<String>> {
    let entry =
        keyring::Entry::new(KEYCHAIN_SERVICE, account).context("create OS keychain entry")?;
    match entry.get_password() {
        Ok(pw) => Ok(Some(pw)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e).context("read device token from OS keychain"),
    }
}

pub fn delete_device_token(account: &str) -> Result<()> {
    let entry =
        keyring::Entry::new(KEYCHAIN_SERVICE, account).context("create OS keychain entry")?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e).context("delete device token from OS keychain"),
    }
}

pub fn item_key(item_type: &SyncItemType, item_id: &str) -> String {
    format!("{}:{item_id}", item_type.as_str())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutboxEntry {
    pub item_type: SyncItemType,
    pub item_id: String,
    pub parent_id: Option<String>,
    pub collection_id: Option<String>,
    pub base_revision: u64,
    pub deleted: bool,
    pub payload: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncConflict {
    pub item_type: SyncItemType,
    pub item_id: String,
    pub parent_id: Option<String>,
    pub collection_id: Option<String>,
    pub client_base_revision: u64,
    pub server_revision: u64,
    pub server_deleted: bool,
    pub server_payload: Value,
    pub local_deleted: bool,
    pub local_payload: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ConflictChoice {
    Local,
    Server,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct TeamSyncState {
    #[serde(default)]
    pub provider: Option<String>,
    #[serde(default)]
    pub invite_code: Option<String>,
    pub server_url: String,
    pub remote_workspace_id: Option<String>,
    pub remote_workspace_name: Option<String>,
    pub member_id: Option<String>,
    pub member_name: Option<String>,
    pub role: Option<TeamRole>,
    pub last_seq: u64,
    pub revisions: HashMap<String, u64>,
    pub outbox: Vec<OutboxEntry>,
    pub conflicts: Vec<SyncConflict>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncCycleReport {
    pub pushed: usize,
    pub pulled: usize,
    pub conflicts: Vec<SyncConflict>,
    pub last_seq: u64,
}

fn collect_folder_items(
    collection_id: &str,
    parent_folder_id: Option<&str>,
    folder: &Folder,
    out: &mut Vec<(SyncItemType, String, Option<String>, Option<String>, Value)>,
) -> Result<()> {
    let mut sanitized = sanitize_folder_for_sync(folder);
    sanitized.folders.clear();
    sanitized.requests.clear();
    out.push((
        SyncItemType::Folder,
        folder.id.clone(),
        parent_folder_id.map(String::from),
        Some(collection_id.to_string()),
        serde_json::to_value(sanitized)?,
    ));
    for sub in &folder.folders {
        collect_folder_items(collection_id, Some(&folder.id), sub, out)?;
    }
    for req in &folder.requests {
        out.push((
            SyncItemType::Request,
            req.id.clone(),
            Some(folder.id.clone()),
            Some(collection_id.to_string()),
            serde_json::to_value(sanitize_request_for_sync(req))?,
        ));
    }
    Ok(())
}

pub fn decompose_collection(
    col: &Collection,
) -> Result<Vec<(SyncItemType, String, Option<String>, Option<String>, Value)>> {
    let mut out = Vec::new();
    let mut sanitized_col = sanitize_collection_for_sync(col);
    sanitized_col.folders.clear();
    sanitized_col.requests.clear();
    out.push((
        SyncItemType::Collection,
        col.id.clone(),
        None,
        Some(col.id.clone()),
        serde_json::to_value(sanitized_col)?,
    ));
    for folder in &col.folders {
        collect_folder_items(&col.id, None, folder, &mut out)?;
    }
    for req in &col.requests {
        out.push((
            SyncItemType::Request,
            req.id.clone(),
            None,
            Some(col.id.clone()),
            serde_json::to_value(sanitize_request_for_sync(req))?,
        ));
    }
    Ok(out)
}

/// Preserves original `base_revision` across repeated offline edits to the same item.
pub fn queue_outbox_item(
    state: &mut TeamSyncState,
    item_type: SyncItemType,
    item_id: String,
    parent_id: Option<String>,
    collection_id: Option<String>,
    deleted: bool,
    payload: Option<Value>,
) {
    let key = item_key(&item_type, &item_id);
    if let Some(existing) = state
        .outbox
        .iter_mut()
        .find(|e| e.item_type == item_type && e.item_id == item_id)
    {
        existing.parent_id = parent_id;
        existing.collection_id = collection_id;
        existing.deleted = deleted;
        existing.payload = payload;
        return;
    }
    let base_revision = state.revisions.get(&key).copied().unwrap_or(0);
    state.outbox.push(OutboxEntry {
        item_type,
        item_id,
        parent_id,
        collection_id,
        base_revision,
        deleted,
        payload,
    });
}

pub fn queue_collection_upsert(store: &LocalStore, workspace_id: &str, col: &Collection) -> Result<()> {
    let mut state: TeamSyncState = store.load_sync_state(workspace_id)?;
    for (t, id, parent_id, collection_id, payload) in decompose_collection(col)? {
        queue_outbox_item(&mut state, t, id, parent_id, collection_id, false, Some(payload));
    }
    store.save_sync_state(workspace_id, &state)
}

pub fn queue_environment_upsert(store: &LocalStore, workspace_id: &str, env: &Environment) -> Result<()> {
    let mut state: TeamSyncState = store.load_sync_state(workspace_id)?;
    let sanitized = serde_json::to_value(sanitize_environment_for_sync(env))?;
    queue_outbox_item(
        &mut state,
        SyncItemType::Environment,
        env.id.clone(),
        None,
        None,
        false,
        Some(sanitized),
    );
    store.save_sync_state(workspace_id, &state)
}

pub fn queue_request_upsert(
    store: &LocalStore,
    workspace_id: &str,
    collection_id: &str,
    parent_folder_id: Option<String>,
    req: &RequestItem,
) -> Result<()> {
    let mut state: TeamSyncState = store.load_sync_state(workspace_id)?;
    let sanitized = serde_json::to_value(sanitize_request_for_sync(req))?;
    queue_outbox_item(
        &mut state,
        SyncItemType::Request,
        req.id.clone(),
        parent_folder_id,
        Some(collection_id.to_string()),
        false,
        Some(sanitized),
    );
    store.save_sync_state(workspace_id, &state)
}

pub fn queue_item_delete(
    store: &LocalStore,
    workspace_id: &str,
    item_type: SyncItemType,
    item_id: &str,
    parent_id: Option<String>,
    collection_id: Option<String>,
) -> Result<()> {
    let mut state: TeamSyncState = store.load_sync_state(workspace_id)?;
    queue_outbox_item(
        &mut state,
        item_type,
        item_id.to_string(),
        parent_id,
        collection_id,
        true,
        None,
    );
    store.save_sync_state(workspace_id, &state)
}

fn find_folder_mut<'a>(folders: &'a mut [Folder], id: &str) -> Option<&'a mut Folder> {
    for f in folders {
        if f.id == id {
            return Some(f);
        }
        if let Some(found) = find_folder_mut(&mut f.folders, id) {
            return Some(found);
        }
    }
    None
}

fn remove_folder_recursive(folders: &mut Vec<Folder>, id: &str) -> bool {
    let before = folders.len();
    folders.retain(|f| f.id != id);
    if folders.len() < before {
        return true;
    }
    for f in folders.iter_mut() {
        if remove_folder_recursive(&mut f.folders, id) {
            return true;
        }
    }
    false
}

fn remove_request_recursive(col: &mut Collection, req_id: &str) -> bool {
    fn in_folders(folders: &mut [Folder], req_id: &str) -> bool {
        for f in folders {
            let before = f.requests.len();
            f.requests.retain(|r| r.id != req_id);
            if f.requests.len() < before || in_folders(&mut f.folders, req_id) {
                return true;
            }
        }
        false
    }
    let before = col.requests.len();
    col.requests.retain(|r| r.id != req_id);
    col.requests.len() < before || in_folders(&mut col.folders, req_id)
}

fn find_request_in_folders<'a>(folders: &'a [Folder], req_id: &str) -> Option<&'a RequestItem> {
    for f in folders {
        if let Some(r) = f.requests.iter().find(|r| r.id == req_id) {
            return Some(r);
        }
        if let Some(r) = find_request_in_folders(&f.folders, req_id) {
            return Some(r);
        }
    }
    None
}

pub fn apply_record_to_store(
    store: &LocalStore,
    workspace_id: &str,
    rec: &SyncItemRecord,
) -> Result<()> {
    match rec.item_type {
        SyncItemType::Environment => {
            if rec.deleted {
                store.delete_environment(workspace_id, &rec.item_id)?;
            } else {
                let mut incoming: Environment = serde_json::from_value(rec.payload.clone())?;
                incoming.workspace_id = workspace_id.to_string();
                incoming.revision = rec.revision;
                let envs = store.list_environments(workspace_id)?;
                let merged = match envs.iter().find(|e| e.id == incoming.id) {
                    Some(loc) => merge_environment_preserve_local(loc, &incoming),
                    None => incoming,
                };
                store.upsert_environment(merged)?;
            }
        }
        SyncItemType::Collection => {
            if rec.deleted {
                store.delete_collection(workspace_id, &rec.item_id)?;
            } else {
                let mut incoming: Collection = serde_json::from_value(rec.payload.clone())?;
                incoming.workspace_id = workspace_id.to_string();
                incoming.revision = rec.revision;
                if let Some(loc) = store.get_collection(workspace_id, &incoming.id)? {
                    incoming.folders = loc.folders.clone();
                    incoming.requests = loc.requests.clone();
                    let merged = merge_collection_preserve_local(&loc, &incoming);
                    store.upsert_collection(merged)?;
                } else {
                    store.upsert_collection(incoming)?;
                }
            }
        }
        SyncItemType::Folder => {
            let Some(col_id) = rec.collection_id.as_deref() else {
                return Ok(());
            };
            let Some(mut col) = store.get_collection(workspace_id, col_id)? else {
                return Ok(());
            };
            if rec.deleted {
                remove_folder_recursive(&mut col.folders, &rec.item_id);
            } else {
                let mut incoming: Folder = serde_json::from_value(rec.payload.clone())?;
                incoming.revision = rec.revision;
                if let Some(existing) = find_folder_mut(&mut col.folders, &incoming.id) {
                    incoming.folders = existing.folders.clone();
                    incoming.requests = existing.requests.clone();
                    *existing = merge_folder_preserve_local(existing, &incoming);
                } else if let Some(parent_id) = rec.parent_id.as_deref() {
                    if let Some(parent) = find_folder_mut(&mut col.folders, parent_id) {
                        parent.folders.push(incoming);
                    } else {
                        col.folders.push(incoming);
                    }
                } else {
                    col.folders.push(incoming);
                }
            }
            store.upsert_collection(col)?;
        }
        SyncItemType::Request => {
            let Some(col_id) = rec.collection_id.as_deref() else {
                return Ok(());
            };
            let Some(mut col) = store.get_collection(workspace_id, col_id)? else {
                return Ok(());
            };
            if rec.deleted {
                remove_request_recursive(&mut col, &rec.item_id);
            } else {
                let mut incoming: RequestItem = serde_json::from_value(rec.payload.clone())?;
                incoming.revision = rec.revision;
                let existing_copy = col
                    .requests
                    .iter()
                    .find(|r| r.id == incoming.id)
                    .or_else(|| find_request_in_folders(&col.folders, &incoming.id))
                    .cloned();
                let merged = match existing_copy.as_ref() {
                    Some(loc) => merge_request_preserve_local(loc, &incoming),
                    None => incoming,
                };
                remove_request_recursive(&mut col, &merged.id);
                if let Some(parent_id) = rec.parent_id.as_deref() {
                    if let Some(parent) = find_folder_mut(&mut col.folders, parent_id) {
                        parent.requests.push(merged);
                    } else {
                        col.requests.push(merged);
                    }
                } else {
                    col.requests.push(merged);
                }
            }
            store.upsert_collection(col)?;
        }
    }
    Ok(())
}

fn push_url(server_url: &str, path: &str) -> String {
    format!("{}{}", server_url.trim_end_matches('/'), path)
}

pub async fn flush_outbox(
    http: &reqwest::Client,
    token: &str,
    store: &LocalStore,
    workspace_id: &str,
) -> Result<(usize, Vec<SyncConflict>)> {
    let mut state: TeamSyncState = store.load_sync_state(workspace_id)?;
    if state.outbox.is_empty() || state.server_url.trim().is_empty() {
        return Ok((0, state.conflicts));
    }

    let push_items: Vec<PushItem> = state
        .outbox
        .iter()
        .map(|e| PushItem {
            item_type: e.item_type.clone(),
            item_id: e.item_id.clone(),
            parent_id: e.parent_id.clone(),
            collection_id: e.collection_id.clone(),
            base_revision: e.base_revision,
            deleted: e.deleted,
            payload: e.payload.clone(),
        })
        .collect();

    let resp = http
        .post(push_url(&state.server_url, "/api/sync/push"))
        .bearer_auth(token)
        .json(&serde_json::json!({ "items": push_items }))
        .send()
        .await
        .context("send sync push")?;

    let status = resp.status();
    if status != reqwest::StatusCode::OK && status != reqwest::StatusCode::CONFLICT {
        let text = resp.text().await.unwrap_or_default();
        anyhow::bail!("sync push failed ({status}): {text}");
    }
    let body: Value = resp.json().await.context("parse sync push response")?;
    let mut pushed = 0usize;

    if let Some(applied) = body["applied"].as_array() {
        for item in applied {
            let Some(t_str) = item["itemType"].as_str() else {
                continue;
            };
            let Some(item_type) = SyncItemType::from_db(t_str) else {
                continue;
            };
            let Some(item_id) = item["itemId"].as_str() else {
                continue;
            };
            let rev = item["revision"].as_u64().unwrap_or(0);
            state.revisions.insert(item_key(&item_type, item_id), rev);
            state
                .outbox
                .retain(|e| !(e.item_type == item_type && e.item_id == item_id));
            pushed += 1;
        }
    }

    if let Some(conflicts) = body["conflicts"].as_array() {
        for c_val in conflicts {
            let c: SyncConflictInfo = serde_json::from_value(c_val.clone())?;
            let local_entry = state
                .outbox
                .iter()
                .position(|e| e.item_type == c.item_type && e.item_id == c.item_id)
                .map(|idx| state.outbox.remove(idx));
            state
                .conflicts
                .retain(|x| !(x.item_type == c.item_type && x.item_id == c.item_id));
            state.conflicts.push(SyncConflict {
                item_type: c.item_type,
                item_id: c.item_id,
                parent_id: c.parent_id.or_else(|| local_entry.as_ref().and_then(|e| e.parent_id.clone())),
                collection_id: c.collection_id.or_else(|| local_entry.as_ref().and_then(|e| e.collection_id.clone())),
                client_base_revision: c.client_base_revision,
                server_revision: c.server_revision,
                server_deleted: c.server_deleted,
                server_payload: c.server_payload,
                local_deleted: local_entry.as_ref().is_some_and(|e| e.deleted),
                local_payload: local_entry.and_then(|e| e.payload),
            });
        }
    }

    let conflicts = state.conflicts.clone();
    store.save_sync_state(workspace_id, &state)?;
    Ok((pushed, conflicts))
}

pub async fn pull_changes(
    http: &reqwest::Client,
    token: &str,
    store: &LocalStore,
    workspace_id: &str,
) -> Result<(usize, Vec<SyncConflict>)> {
    let mut state: TeamSyncState = store.load_sync_state(workspace_id)?;
    if state.server_url.trim().is_empty() {
        return Ok((0, state.conflicts));
    }

    let resp = http
        .get(push_url(
            &state.server_url,
            &format!("/api/sync/pull?since={}", state.last_seq),
        ))
        .bearer_auth(token)
        .send()
        .await
        .context("send sync pull")?;
    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        anyhow::bail!("sync pull failed ({status}): {text}");
    }

    let body: Value = resp.json().await.context("parse sync pull response")?;
    let latest_seq = body["seq"].as_u64().unwrap_or(state.last_seq);
    let records: Vec<SyncItemRecord> = body["items"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| serde_json::from_value(v.clone()).ok())
                .collect()
        })
        .unwrap_or_default();

    let mut pulled = 0usize;
    for rec in records {
        let key = item_key(&rec.item_type, &rec.item_id);
        let has_local_pending = state
            .outbox
            .iter()
            .any(|e| e.item_type == rec.item_type && e.item_id == rec.item_id);
        let has_conflict = state
            .conflicts
            .iter()
            .any(|c| c.item_type == rec.item_type && c.item_id == rec.item_id);

        if has_local_pending {
            let local_entry = state
                .outbox
                .iter()
                .position(|e| e.item_type == rec.item_type && e.item_id == rec.item_id)
                .map(|idx| state.outbox.remove(idx));
            state
                .conflicts
                .retain(|c| !(c.item_type == rec.item_type && c.item_id == rec.item_id));
            state.conflicts.push(SyncConflict {
                item_type: rec.item_type.clone(),
                item_id: rec.item_id.clone(),
                parent_id: rec.parent_id.clone(),
                collection_id: rec.collection_id.clone(),
                client_base_revision: local_entry.as_ref().map(|e| e.base_revision).unwrap_or(0),
                server_revision: rec.revision,
                server_deleted: rec.deleted,
                server_payload: rec.payload.clone(),
                local_deleted: local_entry.as_ref().is_some_and(|e| e.deleted),
                local_payload: local_entry.and_then(|e| e.payload),
            });
            continue;
        }
        if has_conflict {
            continue;
        }

        apply_record_to_store(store, workspace_id, &rec)?;
        state.revisions.insert(key, rec.revision);
        pulled += 1;
    }

    state.last_seq = latest_seq;
    let conflicts = state.conflicts.clone();
    store.save_sync_state(workspace_id, &state)?;
    Ok((pulled, conflicts))
}

pub async fn sync_now(
    http: &reqwest::Client,
    token: &str,
    store: &LocalStore,
    workspace_id: &str,
) -> Result<SyncCycleReport> {
    let (pushed, _) = flush_outbox(http, token, store, workspace_id).await?;
    let (pulled, conflicts) = pull_changes(http, token, store, workspace_id).await?;
    let state: TeamSyncState = store.load_sync_state(workspace_id)?;
    Ok(SyncCycleReport {
        pushed,
        pulled,
        conflicts,
        last_seq: state.last_seq,
    })
}

pub async fn resolve_conflict(
    http: &reqwest::Client,
    token: &str,
    store: &LocalStore,
    workspace_id: &str,
    item_type: SyncItemType,
    item_id: &str,
    choice: ConflictChoice,
) -> Result<SyncCycleReport> {
    let mut state: TeamSyncState = store.load_sync_state(workspace_id)?;
    let Some(idx) = state
        .conflicts
        .iter()
        .position(|c| c.item_type == item_type && c.item_id == item_id)
    else {
        return sync_now(http, token, store, workspace_id).await;
    };
    let conflict = state.conflicts.remove(idx);

    match choice {
        ConflictChoice::Server => {
            let rec = SyncItemRecord {
                seq: state.last_seq,
                item_type: conflict.item_type.clone(),
                item_id: conflict.item_id.clone(),
                parent_id: conflict.parent_id,
                collection_id: conflict.collection_id,
                revision: conflict.server_revision,
                deleted: conflict.server_deleted,
                payload: conflict.server_payload,
                updated_by: String::new(),
                updated_at: String::new(),
            };
            apply_record_to_store(store, workspace_id, &rec)?;
            state
                .revisions
                .insert(item_key(&conflict.item_type, &conflict.item_id), conflict.server_revision);
            store.save_sync_state(workspace_id, &state)?;
            sync_now(http, token, store, workspace_id).await
        }
        ConflictChoice::Local => {
            state.outbox.push(OutboxEntry {
                item_type: conflict.item_type,
                item_id: conflict.item_id,
                parent_id: conflict.parent_id,
                collection_id: conflict.collection_id,
                base_revision: conflict.server_revision,
                deleted: conflict.local_deleted,
                payload: conflict.local_payload,
            });
            store.save_sync_state(workspace_id, &state)?;
            sync_now(http, token, store, workspace_id).await
        }
    }
}

pub fn ws_url_from_http(server_url: &str, token: &str) -> String {
    let trimmed = server_url.trim_end_matches('/');
    let base = if let Some(rest) = trimmed.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = trimmed.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        format!("ws://{trimmed}")
    };
    format!("{base}/ws?token={token}")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncClientEvent {
    pub workspace_id: String,
    pub status: String,
    pub pushed: usize,
    pub pulled: usize,
    pub outbox_count: usize,
    pub conflicts: Vec<SyncConflict>,
}

struct ActiveSyncHandle {
    workspace_id: String,
    stop_tx: watch::Sender<bool>,
    presence_tx: mpsc::UnboundedSender<(Option<String>, Option<String>)>,
}

#[derive(Clone, Default)]
pub struct TeamSyncRuntime {
    http: reqwest::Client,
    active: Arc<Mutex<Option<ActiveSyncHandle>>>,
    status: Arc<Mutex<String>>,
    presence: Arc<Mutex<HashMap<String, PresenceState>>>,
}

impl TeamSyncRuntime {
    pub fn new() -> Self {
        Self {
            http: reqwest::Client::new(),
            active: Arc::new(Mutex::new(None)),
            status: Arc::new(Mutex::new("offline".to_string())),
            presence: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn http(&self) -> &reqwest::Client {
        &self.http
    }

    pub fn connection_status(&self) -> String {
        self.status.lock().unwrap().clone()
    }

    pub fn presence_list(&self) -> Vec<PresenceState> {
        self.presence.lock().unwrap().values().cloned().collect()
    }

    pub fn send_presence(&self, request_id: Option<String>, field: Option<String>) {
        if let Some(handle) = self.active.lock().unwrap().as_ref() {
            let _ = handle.presence_tx.send((request_id, field));
        }
    }

    pub fn stop(&self) {
        if let Some(handle) = self.active.lock().unwrap().take() {
            let _ = handle.stop_tx.send(true);
        }
        self.presence.lock().unwrap().clear();
        *self.status.lock().unwrap() = "offline".to_string();
    }

    pub fn start<F, P>(
        &self,
        store: LocalStore,
        workspace_id: String,
        server_url: String,
        token: String,
        on_sync: F,
        on_presence: P,
    ) where
        F: Fn(SyncClientEvent) + Send + Sync + 'static,
        P: Fn(Vec<PresenceState>) + Send + Sync + 'static,
    {
        self.stop();
        let (stop_tx, mut stop_rx) = watch::channel(false);
        let (presence_tx, mut presence_rx) =
            mpsc::unbounded_channel::<(Option<String>, Option<String>)>();
        *self.active.lock().unwrap() = Some(ActiveSyncHandle {
            workspace_id: workspace_id.clone(),
            stop_tx,
            presence_tx,
        });
        *self.status.lock().unwrap() = "connecting".to_string();

        let http = self.http.clone();
        let status_ref = self.status.clone();
        let presence_ref = self.presence.clone();
        let on_sync = Arc::new(on_sync);
        let on_presence = Arc::new(on_presence);

        let emit_status = {
            let status_ref = status_ref.clone();
            let store = store.clone();
            let ws_id = workspace_id.clone();
            let on_sync = on_sync.clone();
            move |st: &str, pushed: usize, pulled: usize| {
                *status_ref.lock().unwrap() = st.to_string();
                let state: TeamSyncState = store.load_sync_state(&ws_id).unwrap_or_default();
                on_sync(SyncClientEvent {
                    workspace_id: ws_id.clone(),
                    status: st.to_string(),
                    pushed,
                    pulled,
                    outbox_count: state.outbox.len(),
                    conflicts: state.conflicts,
                });
            }
        };

        tokio::spawn(async move {
            let mut backoff_secs = 1u64;
            loop {
                if *stop_rx.borrow() {
                    break;
                }
                emit_status(if backoff_secs == 1 { "connecting" } else { "reconnecting" }, 0, 0);
                let url = ws_url_from_http(&server_url, &token);
                match tokio_tungstenite::connect_async(&url).await {
                    Ok((stream, _)) => {
                        backoff_secs = 1;
                        let (pushed, pulled) = match sync_now(&http, &token, &store, &workspace_id).await {
                            Ok(rep) => (rep.pushed, rep.pulled),
                            Err(e) => {
                                if e.to_string().contains("401") {
                                    emit_status("unauthorized", 0, 0);
                                    break;
                                }
                                (0, 0)
                            }
                        };
                        emit_status("connected", pushed, pulled);

                        let (mut ws_tx, mut ws_rx) = stream.split();
                        loop {
                            tokio::select! {
                                _ = stop_rx.changed() => {
                                    let _ = ws_tx.send(WsMessage::Close(None)).await;
                                    presence_ref.lock().unwrap().clear();
                                    on_presence(vec![]);
                                    return;
                                }
                                Some((req_id, field)) = presence_rx.recv() => {
                                    let msg = json!({
                                        "type": "presence",
                                        "requestId": req_id,
                                        "field": field
                                    });
                                    if ws_tx.send(WsMessage::Text(msg.to_string().into())).await.is_err() {
                                        break;
                                    }
                                }
                                incoming = ws_rx.next() => {
                                    match incoming {
                                        Some(Ok(WsMessage::Text(txt))) => {
                                            if let Ok(val) = serde_json::from_str::<Value>(&txt) {
                                                match val["type"].as_str() {
                                                    Some("sync_update") => {
                                                        if let Ok((pulled, _)) = pull_changes(&http, &token, &store, &workspace_id).await {
                                                            emit_status("connected", 0, pulled);
                                                        }
                                                    }
                                                    Some("presence_snapshot") => {
                                                        let mut map = presence_ref.lock().unwrap();
                                                        map.clear();
                                                        if let Some(arr) = val["members"].as_array() {
                                                            for item in arr {
                                                                if let Ok(p) = serde_json::from_value::<PresenceState>(item.clone()) {
                                                                    map.insert(p.member_id.clone(), p);
                                                                }
                                                            }
                                                        }
                                                        let snap = map.values().cloned().collect();
                                                        drop(map);
                                                        on_presence(snap);
                                                    }
                                                    Some("presence") => {
                                                        if let Ok(p) = serde_json::from_value::<PresenceState>(val) {
                                                            let mut map = presence_ref.lock().unwrap();
                                                            map.insert(p.member_id.clone(), p);
                                                            let snap = map.values().cloned().collect();
                                                            drop(map);
                                                            on_presence(snap);
                                                        }
                                                    }
                                                    Some("presence_leave") => {
                                                        if let Some(mid) = val["memberId"].as_str() {
                                                            let mut map = presence_ref.lock().unwrap();
                                                            map.remove(mid);
                                                            let snap = map.values().cloned().collect();
                                                            drop(map);
                                                            on_presence(snap);
                                                        }
                                                    }
                                                    _ => {}
                                                }
                                            }
                                        }
                                        Some(Ok(WsMessage::Close(_))) | Some(Err(_)) | None => break,
                                        _ => {}
                                    }
                                }
                            }
                        }
                        presence_ref.lock().unwrap().clear();
                        on_presence(vec![]);
                    }
                    Err(e) => {
                        if e.to_string().contains("401") {
                            emit_status("unauthorized", 0, 0);
                            break;
                        }
                    }
                }
                emit_status("reconnecting", 0, 0);
                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_secs(backoff_secs)) => {
                        backoff_secs = (backoff_secs * 2).min(15);
                    }
                    _ = stop_rx.changed() => break,
                }
            }
        });
    }

    pub fn active_workspace_id(&self) -> Option<String> {
        self.active.lock().unwrap().as_ref().map(|h| h.workspace_id.clone())
    }

    pub fn start_firebase<T, F, P>(
        &self,
        store: LocalStore,
        workspace_id: String,
        database_url: String,
        remote_workspace_id: String,
        uid: String,
        member_name: String,
        get_token: T,
        on_sync: F,
        on_presence: P,
    ) where
        T: Fn() -> std::pin::Pin<Box<dyn std::future::Future<Output = std::result::Result<String, String>> + Send>>
            + Send
            + Sync
            + 'static,
        F: Fn(SyncClientEvent) + Send + Sync + 'static,
        P: Fn(Vec<PresenceState>) + Send + Sync + 'static,
    {
        self.stop();
        let (stop_tx, mut stop_rx) = watch::channel(false);
        let (presence_tx, mut presence_rx) =
            mpsc::unbounded_channel::<(Option<String>, Option<String>)>();
        *self.active.lock().unwrap() = Some(ActiveSyncHandle {
            workspace_id: workspace_id.clone(),
            stop_tx,
            presence_tx,
        });
        *self.status.lock().unwrap() = "connecting".to_string();

        let http = self.http.clone();
        let status_ref = self.status.clone();
        let presence_ref = self.presence.clone();
        let on_sync = Arc::new(on_sync);
        let on_presence = Arc::new(on_presence);
        let get_token = Arc::new(get_token);

        let emit = {
            let status_ref = status_ref.clone();
            let store = store.clone();
            let ws_id = workspace_id.clone();
            let on_sync = on_sync.clone();
            move |st: &str, pushed: usize, pulled: usize| {
                *status_ref.lock().unwrap() = st.to_string();
                let state: TeamSyncState = store.load_sync_state(&ws_id).unwrap_or_default();
                on_sync(SyncClientEvent {
                    workspace_id: ws_id.clone(),
                    status: st.to_string(),
                    pushed,
                    pulled,
                    outbox_count: state.outbox.len(),
                    conflicts: state.conflicts,
                });
            }
        };

        tokio::spawn(async move {
            let mut backoff_secs = 1u64;
            loop {
                if *stop_rx.borrow() {
                    break;
                }
                emit(if backoff_secs == 1 { "connecting" } else { "reconnecting" }, 0, 0);
                let token = match get_token().await {
                    Ok(t) => t,
                    Err(_) => {
                        emit("unauthorized", 0, 0);
                        tokio::select! {
                            _ = tokio::time::sleep(Duration::from_secs(backoff_secs)) => {
                                backoff_secs = (backoff_secs * 2).min(15);
                                continue;
                            }
                            _ = stop_rx.changed() => break,
                        }
                    }
                };

                if let Ok((pulled, pres)) = crate::teamsync::firebase::pull_workspace(
                    &http,
                    &database_url,
                    &token,
                    &remote_workspace_id,
                    &store,
                    &workspace_id,
                )
                .await
                {
                    let mut map = presence_ref.lock().unwrap();
                    map.clear();
                    for p in &pres {
                        map.insert(p.member_id.clone(), p.clone());
                    }
                    drop(map);
                    on_presence(pres);
                    emit("connected", 0, pulled);
                    backoff_secs = 1;
                }

                let sse_url = format!(
                    "{}/workspaces/{}.json?auth={}",
                    database_url.trim_end_matches('/'),
                    remote_workspace_id,
                    token
                );
                let sse_resp = http
                    .get(&sse_url)
                    .header("Accept", "text/event-stream")
                    .send()
                    .await;

                match sse_resp {
                    Ok(resp) if resp.status().is_success() => {
                        let mut stream = resp.bytes_stream();
                        let mut buf = String::new();
                        let mut saw_initial = false;
                        loop {
                            tokio::select! {
                                _ = stop_rx.changed() => {
                                    let _ = crate::teamsync::firebase::clear_presence(
                                        &http, &database_url, &token, &remote_workspace_id, &uid
                                    ).await;
                                    presence_ref.lock().unwrap().clear();
                                    on_presence(vec![]);
                                    return;
                                }
                                Some((req_id, field)) = presence_rx.recv() => {
                                    let _ = crate::teamsync::firebase::set_presence(
                                        &http,
                                        &database_url,
                                        &token,
                                        &remote_workspace_id,
                                        &uid,
                                        &member_name,
                                        req_id,
                                        field,
                                    ).await;
                                }
                                chunk = stream.next() => {
                                    match chunk {
                                        Some(Ok(bytes)) => {
                                            buf.push_str(&String::from_utf8_lossy(&bytes));
                                            while let Some(pos) = buf.find("\n\n") {
                                                let block = buf[..pos].to_string();
                                                buf.drain(..pos + 2);
                                                let mut ev_name = "";
                                                for line in block.lines() {
                                                    if let Some(rest) = line.strip_prefix("event:") {
                                                        ev_name = rest.trim();
                                                    }
                                                }
                                                if ev_name == "auth_revoked" || ev_name == "cancel" {
                                                    break;
                                                }
                                                if ev_name == "put" || ev_name == "patch" {
                                                    if !saw_initial {
                                                        saw_initial = true;
                                                        continue;
                                                    }
                                                    if let Ok((pulled, pres)) = crate::teamsync::firebase::pull_workspace(
                                                        &http,
                                                        &database_url,
                                                        &token,
                                                        &remote_workspace_id,
                                                        &store,
                                                        &workspace_id,
                                                    ).await {
                                                        let mut map = presence_ref.lock().unwrap();
                                                        map.clear();
                                                        for p in &pres {
                                                            map.insert(p.member_id.clone(), p.clone());
                                                        }
                                                        drop(map);
                                                        on_presence(pres);
                                                        emit("connected", 0, pulled);
                                                    }
                                                }
                                            }
                                        }
                                        Some(Err(_)) | None => break,
                                    }
                                }
                            }
                        }
                    }
                    _ => {}
                }

                emit("reconnecting", 0, 0);
                tokio::select! {
                    _ = tokio::time::sleep(Duration::from_secs(backoff_secs)) => {
                        backoff_secs = (backoff_secs * 2).min(15);
                    }
                    _ = stop_rx.changed() => break,
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AuthConfig, HttpMethod};
    use crate::teamserver::{TeamDb, build_team_server_router};
    use serde_json::json;
    use std::net::SocketAddr;
    use uuid::Uuid;

    async fn spawn_server(db: TeamDb) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(
                listener,
                build_team_server_router(db).into_make_service_with_connect_info::<SocketAddr>(),
            )
            .await;
        });
        format!("http://{addr}")
    }

    #[tokio::test]
    async fn offline_outbox_restart_conflict_409_tombstone_and_viewer_403() {
        let tmp = std::env::temp_dir().join(format!("velloz-sync-test-{}", Uuid::new_v4()));
        let db_path = tmp.join("server.db");
        let db = TeamDb::open(&db_path).unwrap();
        let setup_code = db.ensure_setup_code(false).unwrap().unwrap();
        let base = spawn_server(db.clone()).await;
        let http = reqwest::Client::new();

        // Setup owner A + invite editor B + invite viewer C
        let owner: Value = http
            .post(format!("{base}/api/setup"))
            .json(&json!({ "setupCode": setup_code, "name": "Alice" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let token_a = owner["token"].as_str().unwrap().to_string();

        let inv_b: Value = http
            .post(format!("{base}/api/invites"))
            .bearer_auth(&token_a)
            .json(&json!({ "role": "editor" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let join_b: Value = http
            .post(format!("{base}/api/join"))
            .json(&json!({ "inviteCode": inv_b["code"], "name": "Bob" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let token_b = join_b["token"].as_str().unwrap().to_string();

        let inv_c: Value = http
            .post(format!("{base}/api/invites"))
            .bearer_auth(&token_a)
            .json(&json!({ "role": "viewer" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let join_c: Value = http
            .post(format!("{base}/api/join"))
            .json(&json!({ "inviteCode": inv_c["code"], "name": "Cara" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let token_c = join_c["token"].as_str().unwrap().to_string();

        let store_a_dir = tmp.join("client-a");
        let store_b_dir = tmp.join("client-b");
        let store_c_dir = tmp.join("client-c");
        let store_a = LocalStore::open_at(&store_a_dir).unwrap();
        let store_b = LocalStore::open_at(&store_b_dir).unwrap();
        let store_c = LocalStore::open_at(&store_c_dir).unwrap();
        let ws = "ws-team";

        for st in [&store_a, &store_b, &store_c] {
            let state = TeamSyncState {
                server_url: base.clone(),
                ..Default::default()
            };
            st.save_sync_state(ws, &state).unwrap();
        }

        // A edits offline (with a secret bearer token!) and persists across reopen
        let mut col = Collection::new(ws, "Core API");
        let mut req = RequestItem::new("Get Users", HttpMethod::Get, "https://api.test/users");
        req.auth = AuthConfig::Bearer {
            token: "TOP_SECRET_LOCAL_ONLY".into(),
        };
        let req_id = req.id.clone();
        col.requests.push(req);
        store_a.upsert_collection(col.clone()).unwrap();
        queue_collection_upsert(&store_a, ws, &col).unwrap();

        // Simulate app restart for A
        drop(store_a);
        let store_a = LocalStore::open_at(&store_a_dir).unwrap();
        let persisted_state: TeamSyncState = store_a.load_sync_state(ws).unwrap();
        assert_eq!(persisted_state.outbox.len(), 2);

        // Flush A -> server, B pulls
        let rep_a = sync_now(&http, &token_a, &store_a, ws).await.unwrap();
        assert_eq!(rep_a.pushed, 2);
        let rep_b = sync_now(&http, &token_b, &store_b, ws).await.unwrap();
        assert_eq!(rep_b.pulled, 2);
        assert_eq!(store_b.list_collections(ws).unwrap()[0].requests.len(), 1);

        // Verify secret never entered server SQLite
        let raw_db: Vec<String> = db
            .conn()
            .lock()
            .unwrap()
            .prepare("SELECT payload FROM sync_items")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert!(raw_db.iter().all(|p| !p.contains("TOP_SECRET_LOCAL_ONLY")));

        // Conflicting edits on same request by A and B -> 409, both versions preserved
        let mut col_a = store_a.list_collections(ws).unwrap().pop().unwrap();
        col_a.requests[0].name = "Users (Alice)".into();
        store_a.upsert_collection(col_a.clone()).unwrap();
        queue_collection_upsert(&store_a, ws, &col_a).unwrap();
        sync_now(&http, &token_a, &store_a, ws).await.unwrap();

        let mut col_b = store_b.list_collections(ws).unwrap().pop().unwrap();
        col_b.requests[0].name = "Users (Bob)".into();
        store_b.upsert_collection(col_b.clone()).unwrap();
        queue_collection_upsert(&store_b, ws, &col_b).unwrap();
        let (_, conflicts_b) = flush_outbox(&http, &token_b, &store_b, ws).await.unwrap();
        assert_eq!(conflicts_b.len(), 1);
        assert_eq!(conflicts_b[0].server_payload["name"], "Users (Alice)");
        assert_eq!(
            conflicts_b[0].local_payload.as_ref().unwrap()["name"],
            "Users (Bob)"
        );

        // Bob chooses his version -> pushed with server revision
        let res_b = resolve_conflict(
            &http,
            &token_b,
            &store_b,
            ws,
            SyncItemType::Request,
            &req_id,
            ConflictChoice::Local,
        )
        .await
        .unwrap();
        assert!(res_b.conflicts.is_empty());

        // Delete on A -> tombstone deletes on B and does not reappear
        queue_item_delete(
            &store_a,
            ws,
            SyncItemType::Request,
            &req_id,
            None,
            Some(col.id.clone()),
        )
        .unwrap();
        // Force pull A first so A sees Bob's revision, then resolve delete
        let (_, conf_a) = sync_now(&http, &token_a, &store_a, ws)
            .await
            .map(|r| (r.pushed, r.conflicts))
            .unwrap();
        if !conf_a.is_empty() {
            resolve_conflict(
                &http,
                &token_a,
                &store_a,
                ws,
                SyncItemType::Request,
                &req_id,
                ConflictChoice::Local,
            )
            .await
            .unwrap();
        }
        sync_now(&http, &token_b, &store_b, ws).await.unwrap();
        assert!(store_b.list_collections(ws).unwrap()[0].requests.is_empty());
        // Pulling again does not resurrect deleted item
        sync_now(&http, &token_b, &store_b, ws).await.unwrap();
        assert!(store_b.list_collections(ws).unwrap()[0].requests.is_empty());

        // Viewer cannot push (403)
        queue_collection_upsert(&store_c, ws, &Collection::new(ws, "Viewer Hack")).unwrap();
        let viewer_err = flush_outbox(&http, &token_c, &store_c, ws).await.unwrap_err();
        assert!(viewer_err.to_string().contains("403"), "got: {viewer_err}");

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
