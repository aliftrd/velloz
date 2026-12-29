pub mod git;

use crate::models::{
    AuthConfig, BodyConfig, Collection, EnvVariable, Environment, Folder, HttpMethod, KeyValue,
    RequestItem, RequestSettings,
};
use crate::storage::LocalStore;
use crate::storage::secrets::{
    merge_collection_preserve_local, merge_environment_preserve_local,
    sanitize_collection_for_sync, sanitize_environment_for_sync,
};
use anyhow::{Context, Result};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

pub const STANDALONE_COLLECTION_ID: &str = "__velloz_standalone__";
const VELLOZ_META_FILE: &str = "velloz.toml";
const ENVIRONMENTS_DIR: &str = "environments";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ExportReport {
    pub written_files: usize,
    pub unchanged_files: usize,
    pub removed_files: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitSyncState {
    pub repo_path: Option<String>,
    pub repo_url: Option<String>,
    pub last_synced_at: Option<String>,
    #[serde(default)]
    pub pending_import: bool,
    #[serde(default)]
    pub synced_collection_ids: Vec<String>,
    #[serde(default)]
    pub synced_environment_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PendingDeletion {
    pub kind: String,
    pub id: String,
    pub name: String,
    pub parent_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportOutcome {
    pub applied: bool,
    pub imported_collections: usize,
    pub imported_environments: usize,
    pub deleted_items: Vec<PendingDeletion>,
    pub pending_deletions: Vec<PendingDeletion>,
}

#[derive(Debug, Clone)]
pub struct ParsedSyncWorkspace {
    pub collections: Vec<Collection>,
    pub environments: Vec<Environment>,
}

// Scalars precede tables/arrays so toml::to_string_pretty never hits ValueAfterTable.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct SyncVarToml {
    id: String,
    key: String,
    #[serde(default)]
    initial_value: String,
    #[serde(default = "default_true")]
    enabled: bool,
    #[serde(default)]
    secret: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CollectionToml {
    velloz_type: String,
    id: String,
    name: String,
    #[serde(default)]
    order: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pre_request_script: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    test_script: String,
    #[serde(default)]
    auth: AuthConfig,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    variables: Vec<SyncVarToml>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct FolderToml {
    velloz_type: String,
    id: String,
    name: String,
    #[serde(default)]
    order: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pre_request_script: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    test_script: String,
    #[serde(default)]
    auth: AuthConfig,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RequestToml {
    velloz_type: String,
    id: String,
    name: String,
    #[serde(default)]
    order: u32,
    #[serde(default = "default_protocol")]
    protocol: String,
    #[serde(default)]
    method: HttpMethod,
    #[serde(default)]
    url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pre_request_script: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    test_script: String,
    #[serde(default)]
    auth: AuthConfig,
    #[serde(default)]
    body: BodyConfig,
    #[serde(default)]
    settings: RequestSettings,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    params: Vec<KeyValue>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    headers: Vec<KeyValue>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct EnvironmentToml {
    velloz_type: String,
    id: String,
    name: String,
    #[serde(default)]
    order: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    variables: Vec<SyncVarToml>,
}

fn default_true() -> bool {
    true
}

fn default_protocol() -> String {
    "http".to_string()
}

impl From<&EnvVariable> for SyncVarToml {
    fn from(v: &EnvVariable) -> Self {
        Self {
            id: v.id.clone(),
            key: v.key.clone(),
            initial_value: v.initial_value.clone(),
            enabled: v.enabled,
            secret: v.secret,
        }
    }
}

impl From<SyncVarToml> for EnvVariable {
    fn from(v: SyncVarToml) -> Self {
        Self {
            id: v.id,
            key: v.key,
            initial_value: v.initial_value,
            current_value: String::new(),
            enabled: v.enabled,
            secret: v.secret,
        }
    }
}

pub fn slugify(name: &str) -> String {
    let mut out = String::with_capacity(name.len());
    let mut prev_dash = false;
    for ch in name.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    let trimmed = out.trim_matches('-');
    if trimmed.is_empty() {
        "item".to_string()
    } else {
        trimmed.to_string()
    }
}

fn short_id_suffix(id: &str) -> String {
    let s: String = id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .take(6)
        .collect();
    if s.is_empty() { "dup".to_string() } else { s }
}

fn allocate_slug(
    name: &str,
    id: &str,
    used: &mut HashSet<String>,
    reserved: &[&str],
) -> String {
    let base = slugify(name);
    let is_taken = |cand: &str, used: &HashSet<String>| {
        used.contains(cand) || reserved.iter().any(|r| r.eq_ignore_ascii_case(cand))
    };
    if !is_taken(&base, used) {
        used.insert(base.clone());
        return base;
    }
    let with_id = format!("{base}-{}", short_id_suffix(id));
    if !is_taken(&with_id, used) {
        used.insert(with_id.clone());
        return with_id;
    }
    let mut n = 2usize;
    loop {
        let cand = format!("{with_id}-{n}");
        if !is_taken(&cand, used) {
            used.insert(cand.clone());
            return cand;
        }
        n += 1;
    }
}

pub fn normalize_script_to_vz(script: &str) -> String {
    if !script.contains("pm.") {
        return script.to_string();
    }
    static PM_RE: OnceLock<Regex> = OnceLock::new();
    let re = PM_RE.get_or_init(|| {
        Regex::new(
            r"\bpm\.(test|expect|response|request|environment|globals|variables|collectionVariables|iterationData|info|sendRequest|visualizer)\b",
        )
        .expect("valid pm->vz regex")
    });
    re.replace_all(script, "vz.$1").into_owned()
}

fn serialize_request_toml(req: &RequestItem, order: u32) -> Result<String> {
    let doc = RequestToml {
        velloz_type: "request".to_string(),
        id: req.id.clone(),
        name: req.name.clone(),
        order,
        protocol: req.protocol.clone(),
        method: req.method.clone(),
        url: req.url.clone(),
        description: req.description.clone().filter(|s| !s.is_empty()),
        pre_request_script: normalize_script_to_vz(&req.pre_request_script),
        test_script: normalize_script_to_vz(&req.test_script),
        auth: req.auth.clone(),
        body: req.body.clone(),
        settings: req.settings.clone(),
        params: req.params.clone(),
        headers: req.headers.clone(),
    };
    toml::to_string_pretty(&doc).context("serialize request TOML")
}

fn collect_folder_files(
    dir: &Path,
    folder: &Folder,
    order: u32,
    desired: &mut BTreeMap<PathBuf, String>,
) -> Result<()> {
    let meta = FolderToml {
        velloz_type: "folder".to_string(),
        id: folder.id.clone(),
        name: folder.name.clone(),
        order,
        description: folder.description.clone().filter(|s| !s.is_empty()),
        pre_request_script: normalize_script_to_vz(&folder.pre_request_script),
        test_script: normalize_script_to_vz(&folder.test_script),
        auth: folder.auth.clone(),
    };
    desired.insert(
        dir.join(VELLOZ_META_FILE),
        toml::to_string_pretty(&meta).context("serialize folder TOML")?,
    );

    let mut used_dirs = HashSet::new();
    for (idx, sub) in folder.folders.iter().enumerate() {
        let slug = allocate_slug(&sub.name, &sub.id, &mut used_dirs, &[".git"]);
        collect_folder_files(&dir.join(slug), sub, (idx + 1) as u32, desired)?;
    }

    let mut used_reqs = HashSet::new();
    for (idx, req) in folder.requests.iter().enumerate() {
        let slug = allocate_slug(&req.name, &req.id, &mut used_reqs, &["velloz"]);
        desired.insert(
            dir.join(format!("{slug}.toml")),
            serialize_request_toml(req, (idx + 1) as u32)?,
        );
    }
    Ok(())
}

fn is_managed_velloz_toml(path: &Path) -> bool {
    if path.extension().and_then(|e| e.to_str()) != Some("toml") {
        return false;
    }
    let Ok(raw) = fs::read_to_string(path) else {
        return false;
    };
    raw.lines().any(|line| {
        let trimmed = line.trim();
        matches!(
            trimmed,
            "velloz_type = \"collection\""
                | "velloz_type = \"folder\""
                | "velloz_type = \"request\""
                | "velloz_type = \"environment\""
        )
    })
}

fn collect_existing_managed_files(root: &Path, dir: &Path, out: &mut Vec<PathBuf>) -> Result<()> {
    if !dir.exists() {
        return Ok(());
    }
    for entry in fs::read_dir(dir).with_context(|| format!("read dir {:?}", dir))? {
        let entry = entry?;
        let path = entry.path();
        let name = entry.file_name();
        if name == ".git" || name == ".velloz-sync" {
            continue;
        }
        if path.is_dir() {
            collect_existing_managed_files(root, &path, out)?;
        } else if path.is_file() && is_managed_velloz_toml(&path) {
            out.push(path);
        }
    }
    Ok(())
}

fn prune_empty_ancestor_dirs(root: &Path, mut dir: &Path) {
    while dir != root && dir.starts_with(root) {
        let is_empty = fs::read_dir(dir)
            .map(|mut it| it.next().is_none())
            .unwrap_or(false);
        if is_empty {
            let _ = fs::remove_dir(dir);
            let Some(parent) = dir.parent() else { break };
            dir = parent;
        } else {
            break;
        }
    }
}

fn plan_workspace_toml_files(
    sync_root: &Path,
    collections: &[Collection],
    environments: &[Environment],
) -> Result<BTreeMap<PathBuf, String>> {
    let mut desired: BTreeMap<PathBuf, String> = BTreeMap::new();

    let mut used_col_dirs = HashSet::new();
    let syncable_cols: Vec<&Collection> = collections
        .iter()
        .filter(|c| c.id != STANDALONE_COLLECTION_ID)
        .collect();
    for (idx, col) in syncable_cols.iter().enumerate() {
        let sanitized = sanitize_collection_for_sync(col);
        let slug = allocate_slug(
            &sanitized.name,
            &sanitized.id,
            &mut used_col_dirs,
            &[ENVIRONMENTS_DIR, ".git", ".velloz-sync"],
        );
        let col_dir = sync_root.join(slug);
        let meta = CollectionToml {
            velloz_type: "collection".to_string(),
            id: sanitized.id.clone(),
            name: sanitized.name.clone(),
            order: (idx + 1) as u32,
            description: sanitized.description.clone().filter(|s| !s.is_empty()),
            pre_request_script: normalize_script_to_vz(&sanitized.pre_request_script),
            test_script: normalize_script_to_vz(&sanitized.test_script),
            auth: sanitized.auth.clone(),
            variables: sanitized.variables.iter().map(SyncVarToml::from).collect(),
        };
        desired.insert(
            col_dir.join(VELLOZ_META_FILE),
            toml::to_string_pretty(&meta).context("serialize collection TOML")?,
        );

        let mut used_folders = HashSet::new();
        for (fidx, folder) in sanitized.folders.iter().enumerate() {
            let fslug = allocate_slug(&folder.name, &folder.id, &mut used_folders, &[".git"]);
            collect_folder_files(&col_dir.join(fslug), folder, (fidx + 1) as u32, &mut desired)?;
        }

        let mut used_reqs = HashSet::new();
        for (ridx, req) in sanitized.requests.iter().enumerate() {
            let rslug = allocate_slug(&req.name, &req.id, &mut used_reqs, &["velloz"]);
            desired.insert(
                col_dir.join(format!("{rslug}.toml")),
                serialize_request_toml(req, (ridx + 1) as u32)?,
            );
        }
    }

    let env_dir = sync_root.join(ENVIRONMENTS_DIR);
    let mut used_envs = HashSet::new();
    for (idx, env) in environments.iter().enumerate() {
        let sanitized = sanitize_environment_for_sync(env);
        let slug = allocate_slug(&sanitized.name, &sanitized.id, &mut used_envs, &[]);
        let doc = EnvironmentToml {
            velloz_type: "environment".to_string(),
            id: sanitized.id.clone(),
            name: sanitized.name.clone(),
            order: (idx + 1) as u32,
            variables: sanitized.variables.iter().map(SyncVarToml::from).collect(),
        };
        desired.insert(
            env_dir.join(format!("{slug}.toml")),
            toml::to_string_pretty(&doc).context("serialize environment TOML")?,
        );
    }

    Ok(desired)
}

pub fn repo_has_velloz_files(sync_root: &Path) -> bool {
    let mut existing = Vec::new();
    collect_existing_managed_files(sync_root, sync_root, &mut existing).is_ok()
        && !existing.is_empty()
}

/// Counts how many managed TOML files would be written or removed if exported right now.
pub fn count_pending_export_changes(
    sync_root: &Path,
    collections: &[Collection],
    environments: &[Environment],
) -> Result<usize> {
    if !sync_root.exists() {
        return Ok(0);
    }
    let desired = plan_workspace_toml_files(sync_root, collections, environments)?;
    let mut existing = Vec::new();
    collect_existing_managed_files(sync_root, sync_root, &mut existing)?;

    let mut changes = 0usize;
    for path in existing {
        if !desired.contains_key(&path) {
            changes += 1;
        }
    }
    for (path, content) in desired {
        let same = fs::read_to_string(&path)
            .ok()
            .is_some_and(|cur| cur == content);
        if !same {
            changes += 1;
        }
    }
    Ok(changes)
}

/// Exports collections and environments into deterministic, secret-free TOML files.
/// Only writes files whose content changed, and only removes stale Velloz-managed `.toml` files.
pub fn export_workspace_to_toml(
    sync_root: &Path,
    collections: &[Collection],
    environments: &[Environment],
) -> Result<ExportReport> {
    fs::create_dir_all(sync_root).with_context(|| format!("create sync root {:?}", sync_root))?;

    let desired = plan_workspace_toml_files(sync_root, collections, environments)?;

    let mut existing = Vec::new();
    collect_existing_managed_files(sync_root, sync_root, &mut existing)?;

    let mut removed_files = 0usize;
    for path in existing {
        if !desired.contains_key(&path) {
            fs::remove_file(&path).with_context(|| format!("remove stale {:?}", path))?;
            removed_files += 1;
            if let Some(parent) = path.parent() {
                prune_empty_ancestor_dirs(sync_root, parent);
            }
        }
    }

    let mut written_files = 0usize;
    let mut unchanged_files = 0usize;
    for (path, content) in desired {
        let same = fs::read_to_string(&path)
            .ok()
            .is_some_and(|cur| cur == content);
        if same {
            unchanged_files += 1;
            continue;
        }
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).with_context(|| format!("create dir {:?}", parent))?;
        }
        fs::write(&path, content).with_context(|| format!("write {:?}", path))?;
        written_files += 1;
    }

    Ok(ExportReport {
        written_files,
        unchanged_files,
        removed_files,
    })
}

fn sync_state_path(store: &LocalStore, workspace_id: &str) -> PathBuf {
    store
        .root()
        .join("workspaces")
        .join(workspace_id)
        .join("git_sync_state.json")
}

pub fn load_git_sync_state(store: &LocalStore, workspace_id: &str) -> Result<GitSyncState> {
    let path = sync_state_path(store, workspace_id);
    if !path.exists() {
        return Ok(GitSyncState::default());
    }
    let raw = fs::read_to_string(&path).with_context(|| format!("read {:?}", path))?;
    serde_json::from_str(&raw).with_context(|| format!("parse {:?}", path))
}

pub fn save_git_sync_state(
    store: &LocalStore,
    workspace_id: &str,
    state: &GitSyncState,
) -> Result<()> {
    let path = sync_state_path(store, workspace_id);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let raw = serde_json::to_string_pretty(state)?;
    fs::write(&path, raw).with_context(|| format!("write {:?}", path))?;
    Ok(())
}

fn display_rel(sync_root: &Path, path: &Path) -> String {
    path.strip_prefix(sync_root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

pub fn has_conflict_markers(content: &str) -> bool {
    content.lines().any(|line| {
        line.starts_with("<<<<<<<") || line.starts_with("=======") || line.starts_with(">>>>>>>")
    })
}

fn read_and_validate_toml<T: for<'de> Deserialize<'de>>(
    sync_root: &Path,
    path: &Path,
    expected_type: &str,
    actual_type_of: impl FnOnce(&T) -> &str,
) -> Result<T> {
    let rel = display_rel(sync_root, path);
    let raw = fs::read_to_string(path).with_context(|| format!("failed to read {rel}"))?;
    if has_conflict_markers(&raw) {
        anyhow::bail!("Conflict marker found in {rel}. Resolve conflicts before importing.");
    }
    let parsed: T =
        toml::from_str(&raw).map_err(|e| anyhow::anyhow!("Failed to parse {rel}: {e}"))?;
    let actual = actual_type_of(&parsed);
    if actual != expected_type {
        anyhow::bail!(
            "Invalid velloz_type in {rel}: expected \"{expected_type}\", found \"{actual}\""
        );
    }
    Ok(parsed)
}

fn parse_request_file(sync_root: &Path, path: &Path) -> Result<(u32, RequestItem)> {
    let doc: RequestToml = read_and_validate_toml(sync_root, path, "request", |d: &RequestToml| {
        d.velloz_type.as_str()
    })?;
    let req = RequestItem {
        id: doc.id,
        name: doc.name,
        protocol: doc.protocol,
        method: doc.method,
        url: doc.url,
        description: doc.description,
        params: doc.params,
        headers: doc.headers,
        auth: doc.auth,
        body: doc.body,
        pre_request_script: normalize_script_to_vz(&doc.pre_request_script),
        test_script: normalize_script_to_vz(&doc.test_script),
        settings: doc.settings,
        examples: Vec::new(),
        revision: 1,
    };
    Ok((doc.order, req))
}

fn parse_folder_dir(sync_root: &Path, dir: &Path) -> Result<(u32, Folder)> {
    let meta_path = dir.join(VELLOZ_META_FILE);
    if !meta_path.exists() {
        let rel = display_rel(sync_root, &meta_path);
        anyhow::bail!("Missing folder metadata file {rel}");
    }
    let meta: FolderToml =
        read_and_validate_toml(sync_root, &meta_path, "folder", |d: &FolderToml| {
            d.velloz_type.as_str()
        })?;

    let mut sub_entries: Vec<PathBuf> = fs::read_dir(dir)
        .with_context(|| format!("read folder {}", display_rel(sync_root, dir)))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .collect();
    sub_entries.sort();

    let mut folders: Vec<(u32, Folder)> = Vec::new();
    let mut requests: Vec<(u32, RequestItem)> = Vec::new();

    for path in sub_entries {
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if name == VELLOZ_META_FILE || name.starts_with('.') {
            continue;
        }
        if path.is_dir() {
            if path.join(VELLOZ_META_FILE).exists() || dir_contains_toml(&path) {
                folders.push(parse_folder_dir(sync_root, &path)?);
            }
        } else if path.extension().and_then(|e| e.to_str()) == Some("toml") {
            requests.push(parse_request_file(sync_root, &path)?);
        }
    }

    folders.sort_by(|a, b| (a.0, &a.1.name, &a.1.id).cmp(&(b.0, &b.1.name, &b.1.id)));
    requests.sort_by(|a, b| (a.0, &a.1.name, &a.1.id).cmp(&(b.0, &b.1.name, &b.1.id)));

    Ok((
        meta.order,
        Folder {
            id: meta.id,
            name: meta.name,
            description: meta.description,
            auth: meta.auth,
            pre_request_script: normalize_script_to_vz(&meta.pre_request_script),
            test_script: normalize_script_to_vz(&meta.test_script),
            folders: folders.into_iter().map(|(_, f)| f).collect(),
            requests: requests.into_iter().map(|(_, r)| r).collect(),
            revision: 1,
        },
    ))
}

fn dir_contains_toml(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() && p.extension().and_then(|e| e.to_str()) == Some("toml") {
            return true;
        }
        if p.is_dir() && dir_contains_toml(&p) {
            return true;
        }
    }
    false
}

/// Parses and validates all Velloz TOML files in `sync_root` before any local state is mutated.
pub fn parse_workspace_from_toml(
    sync_root: &Path,
    workspace_id: &str,
) -> Result<ParsedSyncWorkspace> {
    if !sync_root.exists() {
        anyhow::bail!("Sync folder does not exist: {}", sync_root.display());
    }

    let mut entries: Vec<PathBuf> = fs::read_dir(sync_root)
        .with_context(|| format!("read sync root {:?}", sync_root))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .collect();
    entries.sort();

    let mut collections: Vec<(u32, Collection)> = Vec::new();
    let mut environments: Vec<(u32, Environment)> = Vec::new();

    for path in entries {
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if name.starts_with('.') || !path.is_dir() {
            continue;
        }
        if name == ENVIRONMENTS_DIR {
            let mut env_files: Vec<PathBuf> = fs::read_dir(&path)
                .with_context(|| format!("read {ENVIRONMENTS_DIR}"))?
                .filter_map(|e| e.ok().map(|e| e.path()))
                .filter(|p| p.is_file() && p.extension().and_then(|e| e.to_str()) == Some("toml"))
                .collect();
            env_files.sort();
            for env_path in env_files {
                let doc: EnvironmentToml = read_and_validate_toml(
                    sync_root,
                    &env_path,
                    "environment",
                    |d: &EnvironmentToml| d.velloz_type.as_str(),
                )?;
                environments.push((
                    doc.order,
                    Environment {
                        id: doc.id,
                        workspace_id: workspace_id.to_string(),
                        name: doc.name,
                        variables: doc.variables.into_iter().map(EnvVariable::from).collect(),
                        revision: 1,
                    },
                ));
            }
            continue;
        }

        let meta_path = path.join(VELLOZ_META_FILE);
        if !meta_path.exists() {
            // Skip unrelated directories in a shared Git repository (e.g. docs/, scripts/).
            continue;
        }

        let meta: CollectionToml = read_and_validate_toml(
            sync_root,
            &meta_path,
            "collection",
            |d: &CollectionToml| d.velloz_type.as_str(),
        )?;

        let mut children: Vec<PathBuf> = fs::read_dir(&path)
            .with_context(|| format!("read collection {}", display_rel(sync_root, &path)))?
            .filter_map(|e| e.ok().map(|e| e.path()))
            .collect();
        children.sort();

        let mut folders: Vec<(u32, Folder)> = Vec::new();
        let mut requests: Vec<(u32, RequestItem)> = Vec::new();

        for child in children {
            let cname = child.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if cname == VELLOZ_META_FILE || cname.starts_with('.') {
                continue;
            }
            if child.is_dir() {
                if child.join(VELLOZ_META_FILE).exists() || dir_contains_toml(&child) {
                    folders.push(parse_folder_dir(sync_root, &child)?);
                }
            } else if child.extension().and_then(|e| e.to_str()) == Some("toml") {
                requests.push(parse_request_file(sync_root, &child)?);
            }
        }

        folders.sort_by(|a, b| (a.0, &a.1.name, &a.1.id).cmp(&(b.0, &b.1.name, &b.1.id)));
        requests.sort_by(|a, b| (a.0, &a.1.name, &a.1.id).cmp(&(b.0, &b.1.name, &b.1.id)));

        collections.push((
            meta.order,
            Collection {
                id: meta.id,
                workspace_id: workspace_id.to_string(),
                name: meta.name,
                description: meta.description,
                auth: meta.auth,
                variables: meta.variables.into_iter().map(EnvVariable::from).collect(),
                pre_request_script: normalize_script_to_vz(&meta.pre_request_script),
                test_script: normalize_script_to_vz(&meta.test_script),
                folders: folders.into_iter().map(|(_, f)| f).collect(),
                requests: requests.into_iter().map(|(_, r)| r).collect(),
                revision: 1,
            },
        ));
    }

    collections.sort_by(|a, b| (a.0, &a.1.name, &a.1.id).cmp(&(b.0, &b.1.name, &b.1.id)));
    environments.sort_by(|a, b| (a.0, &a.1.name, &a.1.id).cmp(&(b.0, &b.1.name, &b.1.id)));

    Ok(ParsedSyncWorkspace {
        collections: collections.into_iter().map(|(_, c)| c).collect(),
        environments: environments.into_iter().map(|(_, e)| e).collect(),
    })
}

fn collect_folder_and_request_ids(
    folders: &[Folder],
    requests: &[RequestItem],
    folder_ids: &mut HashSet<String>,
    request_ids: &mut HashSet<String>,
) {
    for r in requests {
        request_ids.insert(r.id.clone());
    }
    for f in folders {
        folder_ids.insert(f.id.clone());
        collect_folder_and_request_ids(&f.folders, &f.requests, folder_ids, request_ids);
    }
}

fn collect_deleted_children(
    col_name: &str,
    local_folders: &[Folder],
    local_requests: &[RequestItem],
    incoming_folder_ids: &HashSet<String>,
    incoming_request_ids: &HashSet<String>,
    out: &mut Vec<PendingDeletion>,
) {
    for r in local_requests {
        if !incoming_request_ids.contains(&r.id) {
            out.push(PendingDeletion {
                kind: "request".to_string(),
                id: r.id.clone(),
                name: r.name.clone(),
                parent_name: Some(col_name.to_string()),
            });
        }
    }
    for f in local_folders {
        if !incoming_folder_ids.contains(&f.id) {
            out.push(PendingDeletion {
                kind: "folder".to_string(),
                id: f.id.clone(),
                name: f.name.clone(),
                parent_name: Some(col_name.to_string()),
            });
        } else {
            collect_deleted_children(
                col_name,
                &f.folders,
                &f.requests,
                incoming_folder_ids,
                incoming_request_ids,
                out,
            );
        }
    }
}

/// Imports validated TOML files into `LocalStore`, preserving local secrets/examples and
/// untouched local-only data. When previously synced local items would be deleted, returns
/// `applied = false` with `pending_deletions` until `confirm_deletions` is true.
pub fn apply_import_from_toml(
    store: &LocalStore,
    workspace_id: &str,
    sync_root: &Path,
    confirm_deletions: bool,
) -> Result<ImportOutcome> {
    let parsed = parse_workspace_from_toml(sync_root, workspace_id)?;
    let local_cols = store.list_collections(workspace_id)?;
    let local_envs = store.list_environments(workspace_id)?;
    let mut sync_state = load_git_sync_state(store, workspace_id)?;

    let previously_synced_cols: HashSet<&str> = sync_state
        .synced_collection_ids
        .iter()
        .map(String::as_str)
        .collect();
    let previously_synced_envs: HashSet<&str> = sync_state
        .synced_environment_ids
        .iter()
        .map(String::as_str)
        .collect();

    let incoming_col_by_id: HashMap<&str, &Collection> = parsed
        .collections
        .iter()
        .map(|c| (c.id.as_str(), c))
        .collect();
    let incoming_env_by_id: HashMap<&str, &Environment> = parsed
        .environments
        .iter()
        .map(|e| (e.id.as_str(), e))
        .collect();
    let local_col_by_id: HashMap<&str, &Collection> =
        local_cols.iter().map(|c| (c.id.as_str(), c)).collect();
    let local_env_by_id: HashMap<&str, &Environment> =
        local_envs.iter().map(|e| (e.id.as_str(), e)).collect();

    let mut pending_deletions: Vec<PendingDeletion> = Vec::new();

    for col in &local_cols {
        if col.id == STANDALONE_COLLECTION_ID {
            continue;
        }
        if let Some(inc_col) = incoming_col_by_id.get(col.id.as_str()) {
            let mut inc_fids = HashSet::new();
            let mut inc_rids = HashSet::new();
            collect_folder_and_request_ids(
                &inc_col.folders,
                &inc_col.requests,
                &mut inc_fids,
                &mut inc_rids,
            );
            collect_deleted_children(
                &col.name,
                &col.folders,
                &col.requests,
                &inc_fids,
                &inc_rids,
                &mut pending_deletions,
            );
        } else if previously_synced_cols.contains(col.id.as_str()) {
            pending_deletions.push(PendingDeletion {
                kind: "collection".to_string(),
                id: col.id.clone(),
                name: col.name.clone(),
                parent_name: None,
            });
        }
    }

    for env in &local_envs {
        if !incoming_env_by_id.contains_key(env.id.as_str())
            && previously_synced_envs.contains(env.id.as_str())
        {
            pending_deletions.push(PendingDeletion {
                kind: "environment".to_string(),
                id: env.id.clone(),
                name: env.name.clone(),
                parent_name: None,
            });
        }
    }

    if !pending_deletions.is_empty() && !confirm_deletions {
        return Ok(ImportOutcome {
            applied: false,
            imported_collections: 0,
            imported_environments: 0,
            deleted_items: Vec::new(),
            pending_deletions,
        });
    }

    let mut next_cols: Vec<Collection> = Vec::new();
    for inc in &parsed.collections {
        let merged = match local_col_by_id.get(inc.id.as_str()) {
            Some(loc) => {
                let mut m = merge_collection_preserve_local(loc, inc);
                m.revision = loc.revision + 1;
                m
            }
            None => inc.clone(),
        };
        next_cols.push(merged);
    }
    // Preserve local-only collections (never synced) and standalone collection untouched.
    for loc in &local_cols {
        if incoming_col_by_id.contains_key(loc.id.as_str()) {
            continue;
        }
        if loc.id == STANDALONE_COLLECTION_ID || !previously_synced_cols.contains(loc.id.as_str()) {
            next_cols.push(loc.clone());
        }
    }

    let mut next_envs: Vec<Environment> = Vec::new();
    for inc in &parsed.environments {
        let merged = match local_env_by_id.get(inc.id.as_str()) {
            Some(loc) => {
                let mut m = merge_environment_preserve_local(loc, inc);
                m.revision = loc.revision + 1;
                m
            }
            None => inc.clone(),
        };
        next_envs.push(merged);
    }
    for loc in &local_envs {
        if incoming_env_by_id.contains_key(loc.id.as_str()) {
            continue;
        }
        if !previously_synced_envs.contains(loc.id.as_str()) {
            next_envs.push(loc.clone());
        }
    }

    store.save_collections(workspace_id, &next_cols)?;
    store.save_environments(workspace_id, &next_envs)?;

    sync_state.synced_collection_ids = parsed.collections.iter().map(|c| c.id.clone()).collect();
    sync_state.synced_environment_ids = parsed.environments.iter().map(|e| e.id.clone()).collect();
    sync_state.pending_import = false;
    save_git_sync_state(store, workspace_id, &sync_state)?;

    Ok(ImportOutcome {
        applied: true,
        imported_collections: parsed.collections.len(),
        imported_environments: parsed.environments.len(),
        deleted_items: pending_deletions,
        pending_deletions: Vec::new(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{ApiKeyLocation, SavedExample};
    use uuid::Uuid;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("velloz-gitsync-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_kv(id: &str, key: &str, value: &str, initial: &str) -> KeyValue {
        KeyValue {
            id: id.into(),
            key: key.into(),
            value: value.into(),
            initial_value: initial.into(),
            description: None,
            enabled: true,
            is_file: false,
            file_path: None,
        }
    }

    fn read_all_toml_contents(root: &Path) -> String {
        let mut buf = String::new();
        fn walk(dir: &Path, buf: &mut String) {
            if !dir.exists() {
                return;
            }
            for entry in fs::read_dir(dir).unwrap() {
                let p = entry.unwrap().path();
                if p.is_dir() {
                    walk(&p, buf);
                } else if p.extension().and_then(|e| e.to_str()) == Some("toml") {
                    buf.push_str(&fs::read_to_string(&p).unwrap());
                    buf.push('\n');
                }
            }
        }
        walk(root, &mut buf);
        buf
    }

    #[test]
    fn exports_deterministic_toml_layout_handles_duplicate_names_and_is_idempotent() {
        let root = temp_dir("layout");

        let mut req1 = RequestItem::new("Get User", HttpMethod::Get, "https://{{host}}/users");
        req1.id = "req-aaaa11".into();
        let mut req2 = RequestItem::new("Get User", HttpMethod::Post, "https://{{host}}/users");
        req2.id = "req-bbbb22".into();

        let folder = Folder {
            id: "fld-auth".into(),
            name: "Auth Flows".into(),
            description: Some("Auth endpoints".into()),
            auth: AuthConfig::Inherit,
            pre_request_script: String::new(),
            test_script: String::new(),
            folders: vec![],
            requests: vec![req1, req2],
            revision: 1,
        };

        let mut col = Collection::new("ws-1", "Payments API");
        col.id = "col-pay".into();
        col.folders = vec![folder];

        let mut env = Environment::new("ws-1", "Staging");
        env.id = "env-stg".into();
        env.variables = vec![EnvVariable {
            id: "v-host".into(),
            key: "host".into(),
            initial_value: "staging.example.com".into(),
            current_value: "local-override.example.com".into(),
            enabled: true,
            secret: false,
        }];

        let first = export_workspace_to_toml(&root, &[col.clone()], &[env.clone()]).unwrap();
        assert_eq!(first.written_files, 5); // col velloz.toml, folder velloz.toml, 2 reqs, 1 env
        assert_eq!(first.removed_files, 0);

        assert!(root.join("payments-api/velloz.toml").exists());
        assert!(root.join("payments-api/auth-flows/velloz.toml").exists());
        assert!(root.join("payments-api/auth-flows/get-user.toml").exists());
        assert!(root.join("payments-api/auth-flows/get-user-reqbbb.toml").exists());
        assert!(root.join("environments/staging.toml").exists());

        // Second export with no changes writes zero files and keeps mtimes identical
        let mtime_before = fs::metadata(root.join("payments-api/auth-flows/get-user.toml"))
            .unwrap()
            .modified()
            .unwrap();
        let second = export_workspace_to_toml(&root, &[col], &[env]).unwrap();
        assert_eq!(second.written_files, 0);
        assert_eq!(second.unchanged_files, 5);
        assert_eq!(second.removed_files, 0);
        let mtime_after = fs::metadata(root.join("payments-api/auth-flows/get-user.toml"))
            .unwrap()
            .modified()
            .unwrap();
        assert_eq!(mtime_before, mtime_after);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn never_writes_secrets_current_values_auth_or_examples_while_keeping_var_refs() {
        let root = temp_dir("secrets");

        let mut req = RequestItem::new(
            "Secure Endpoint",
            HttpMethod::Post,
            "https://{{host}}/items?api_key=RAW_QUERY_SECRET&token={{kept_token}}&page=1",
        );
        req.id = "req-sec".into();
        req.params = vec![
            sample_kv("p1", "api_key", "PARAM_VAL_SECRET", "PARAM_INIT_SECRET"),
            sample_kv("p2", "token", "{{kept_token}}", "{{kept_token}}"),
            sample_kv("p3", "page", "1", "1"),
        ];
        req.headers = vec![
            sample_kv("h1", "Authorization", "Bearer RAW_HEADER_SECRET", "Bearer RAW_HEADER_INIT"),
            sample_kv("h2", "X-Api-Key", "{{kept_api_key}}", "{{kept_api_key}}"),
            sample_kv("h3", "Accept", "application/json", "application/json"),
        ];
        req.auth = AuthConfig::OAuth2 {
            grant_type: "client_credentials".into(),
            token_url: "https://auth.example.com/token".into(),
            auth_url: None,
            client_id: "RAW_CLIENT_ID_SECRET".into(),
            client_secret: Some("RAW_CLIENT_SECRET".into()),
            scope: Some("read".into()),
            header_prefix: Some("Bearer".into()),
            access_token: Some("RAW_ACCESS_TOKEN_SECRET".into()),
        };
        req.body = BodyConfig::UrlEncoded {
            entries: vec![
                sample_kv("f1", "password", "FORM_PASS_SECRET", "FORM_PASS_INIT"),
                sample_kv("f2", "username", "alice", "alice"),
            ],
        };
        req.examples = vec![SavedExample {
            id: "ex-1".into(),
            name: "200 OK".into(),
            status: 200,
            status_text: "OK".into(),
            headers: vec![sample_kv("eh1", "Set-Cookie", "EXAMPLE_COOKIE_SECRET", "")],
            body: r#"{"secret_blob":"EXAMPLE_BODY_SECRET"}"#.into(),
        }];

        let mut col = Collection::new("ws-1", "Vault API");
        col.id = "col-vault".into();
        col.auth = AuthConfig::ApiKey {
            key: "X-Master".into(),
            value: "COL_AUTH_SECRET".into(),
            location: ApiKeyLocation::Header,
        };
        col.variables = vec![
            EnvVariable {
                id: "cv1".into(),
                key: "master_secret".into(),
                initial_value: "COL_VAR_SECRET".into(),
                current_value: "COL_VAR_CURRENT".into(),
                enabled: true,
                secret: true,
            },
            EnvVariable {
                id: "cv2".into(),
                key: "base_url".into(),
                initial_value: "https://api.example.com".into(),
                current_value: "https://local-override.example.com".into(),
                enabled: true,
                secret: false,
            },
        ];
        col.requests = vec![req];

        let mut env = Environment::new("ws-1", "Prod");
        env.id = "env-prod".into();
        env.variables = vec![
            EnvVariable {
                id: "ev1".into(),
                key: "db_password".into(),
                initial_value: "ENV_SECRET_INIT".into(),
                current_value: "ENV_SECRET_CURRENT".into(),
                enabled: true,
                secret: true,
            },
            EnvVariable {
                id: "ev2".into(),
                key: "ref_secret".into(),
                initial_value: "{{vault_ref}}".into(),
                current_value: "ENV_REF_CURRENT".into(),
                enabled: true,
                secret: true,
            },
        ];

        export_workspace_to_toml(&root, &[col], &[env]).unwrap();
        let all = read_all_toml_contents(&root);

        for forbidden in [
            "RAW_QUERY_SECRET",
            "PARAM_VAL_SECRET",
            "PARAM_INIT_SECRET",
            "RAW_HEADER_SECRET",
            "RAW_HEADER_INIT",
            "RAW_CLIENT_ID_SECRET",
            "RAW_CLIENT_SECRET",
            "RAW_ACCESS_TOKEN_SECRET",
            "FORM_PASS_SECRET",
            "FORM_PASS_INIT",
            "EXAMPLE_COOKIE_SECRET",
            "EXAMPLE_BODY_SECRET",
            "COL_AUTH_SECRET",
            "COL_VAR_SECRET",
            "COL_VAR_CURRENT",
            "local-override.example.com",
            "ENV_SECRET_INIT",
            "ENV_SECRET_CURRENT",
            "ENV_REF_CURRENT",
            "current_value",
            "currentValue",
            "examples",
        ] {
            assert!(!all.contains(forbidden), "forbidden string leaked in TOML: {forbidden}");
        }

        for preserved in ["{{kept_token}}", "{{kept_api_key}}", "{{vault_ref}}", "https://api.example.com"] {
            assert!(all.contains(preserved), "expected preserved value missing: {preserved}");
        }

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn export_cleanup_handles_renames_and_deletes_without_touching_foreign_files() {
        let root = temp_dir("cleanup");
        fs::write(root.join("README.md"), "# Team Repo\n").unwrap();
        fs::write(root.join("Cargo.toml"), "[package]\nname = \"foreign\"\n").unwrap();

        let mut req = RequestItem::new("Old Login", HttpMethod::Post, "https://api.example.com/login");
        req.id = "req-1".into();
        let mut col = Collection::new("ws-1", "Core API");
        col.id = "col-1".into();
        col.requests = vec![req];

        export_workspace_to_toml(&root, &[col.clone()], &[]).unwrap();
        assert!(root.join("core-api/old-login.toml").exists());

        // Rename request and collection
        col.name = "Platform API".into();
        col.requests[0].name = "Sign In".into();
        let report = export_workspace_to_toml(&root, &[col], &[]).unwrap();
        assert_eq!(report.removed_files, 2);
        assert!(!root.join("core-api").exists());
        assert!(root.join("platform-api/sign-in.toml").exists());

        // Foreign files untouched
        assert_eq!(fs::read_to_string(root.join("README.md")).unwrap(), "# Team Repo\n");
        assert_eq!(
            fs::read_to_string(root.join("Cargo.toml")).unwrap(),
            "[package]\nname = \"foreign\"\n"
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn round_trip_export_then_import_into_empty_store_matches_except_secrets_and_examples() {
        let sync_dir = temp_dir("roundtrip-sync");
        let store_dir = temp_dir("roundtrip-store");
        let store = LocalStore::open_at(&store_dir).unwrap();
        let ws = store.list_workspaces().unwrap().remove(0);

        let mut req1 = RequestItem::new(
            "List Orders",
            HttpMethod::Get,
            "https://{{host}}/orders?status=open",
        );
        req1.id = "req-orders".into();
        req1.headers = vec![
            sample_kv("h1", "Accept", "application/json", "application/json"),
            sample_kv("h2", "Authorization", "Bearer TOP_SECRET", "Bearer TOP_SECRET"),
        ];
        req1.body = BodyConfig::Raw {
            language: "json".into(),
            content: r#"{"limit":10}"#.into(),
        };
        req1.test_script = "vz.test('ok', () => {});".into();
        req1.examples = vec![SavedExample {
            id: "ex-1".into(),
            name: "Sample".into(),
            status: 200,
            status_text: "OK".into(),
            headers: vec![],
            body: "{}".into(),
        }];

        let mut req2 = RequestItem::new("Create Order", HttpMethod::Post, "https://{{host}}/orders");
        req2.id = "req-create".into();

        let folder = Folder {
            id: "fld-1".into(),
            name: "Orders".into(),
            description: Some("Order APIs".into()),
            auth: AuthConfig::Bearer {
                token: "{{api_token}}".into(),
            },
            pre_request_script: String::new(),
            test_script: String::new(),
            folders: vec![],
            requests: vec![req1, req2],
            revision: 1,
        };

        let mut col = Collection::new(&ws.id, "Shop API");
        col.id = "col-shop".into();
        col.description = Some("Core e-commerce endpoints".into());
        col.folders = vec![folder];

        let mut env = Environment::new(&ws.id, "Dev");
        env.id = "env-dev".into();
        env.variables = vec![
            EnvVariable {
                id: "v1".into(),
                key: "host".into(),
                initial_value: "dev.shop.local".into(),
                current_value: "override.local".into(),
                enabled: true,
                secret: false,
            },
            EnvVariable {
                id: "v2".into(),
                key: "api_token".into(),
                initial_value: "RAW_SECRET".into(),
                current_value: "LOCAL_SECRET".into(),
                enabled: true,
                secret: true,
            },
        ];

        export_workspace_to_toml(&sync_dir, &[col], &[env]).unwrap();
        let outcome = apply_import_from_toml(&store, &ws.id, &sync_dir, false).unwrap();
        assert!(outcome.applied);
        assert_eq!(outcome.imported_collections, 1);
        assert_eq!(outcome.imported_environments, 1);

        let cols = store.list_collections(&ws.id).unwrap();
        assert_eq!(cols.len(), 1);
        assert_eq!(cols[0].id, "col-shop");
        assert_eq!(cols[0].name, "Shop API");
        assert_eq!(cols[0].folders.len(), 1);
        assert_eq!(cols[0].folders[0].requests.len(), 2);
        assert_eq!(cols[0].folders[0].requests[0].id, "req-orders");
        assert_eq!(cols[0].folders[0].requests[1].id, "req-create");
        assert_eq!(cols[0].folders[0].requests[0].headers[0].value, "application/json");
        assert_eq!(cols[0].folders[0].requests[0].headers[1].value, "");
        assert!(cols[0].folders[0].requests[0].examples.is_empty());
        assert_eq!(cols[0].folders[0].requests[0].test_script, "vz.test('ok', () => {});");

        let envs = store.list_environments(&ws.id).unwrap();
        assert_eq!(envs.len(), 1);
        assert_eq!(envs[0].variables[0].initial_value, "dev.shop.local");
        assert_eq!(envs[0].variables[0].current_value, "");
        assert_eq!(envs[0].variables[1].initial_value, "");
        assert_eq!(envs[0].variables[1].current_value, "");

        let _ = fs::remove_dir_all(&sync_dir);
        let _ = fs::remove_dir_all(&store_dir);
    }

    #[test]
    fn import_merges_by_id_preserving_local_secrets_current_values_and_examples() {
        let sync_dir = temp_dir("merge-sync");
        let store_dir = temp_dir("merge-store");
        let store = LocalStore::open_at(&store_dir).unwrap();
        let ws = store.list_workspaces().unwrap().remove(0);

        let mut local_req = RequestItem::new(
            "Profile",
            HttpMethod::Get,
            "https://api.example.com/me?api_key=MY_LOCAL_QUERY_KEY",
        );
        local_req.id = "req-me".into();
        local_req.auth = AuthConfig::Bearer {
            token: "MY_LOCAL_BEARER".into(),
        };
        local_req.headers = vec![sample_kv("h1", "X-Api-Key", "MY_LOCAL_HDR", "MY_LOCAL_HDR")];
        local_req.examples = vec![SavedExample {
            id: "ex-local".into(),
            name: "Local Example".into(),
            status: 200,
            status_text: "OK".into(),
            headers: vec![],
            body: r#"{"ok":true}"#.into(),
        }];

        let mut local_col = Collection::new(&ws.id, "Users API");
        local_col.id = "col-users".into();
        local_col.requests = vec![local_req.clone()];
        store.upsert_collection(local_col.clone()).unwrap();

        let mut local_env = Environment::new(&ws.id, "Prod");
        local_env.id = "env-prod".into();
        local_env.variables = vec![
            EnvVariable {
                id: "v1".into(),
                key: "host".into(),
                initial_value: "api.example.com".into(),
                current_value: "my-laptop-override.local".into(),
                enabled: true,
                secret: false,
            },
            EnvVariable {
                id: "v2".into(),
                key: "secret_key".into(),
                initial_value: "LOCAL_SECRET_INIT".into(),
                current_value: "LOCAL_SECRET_CURRENT".into(),
                enabled: true,
                secret: true,
            },
        ];
        store.upsert_environment(local_env.clone()).unwrap();

        // Team edits the request name and URL (sanitized in sync repo)
        let mut team_col = local_col.clone();
        team_col.requests[0].name = "Current User Profile".into();
        team_col.requests[0].url = "https://api.example.com/v2/me?api_key=".into();
        export_workspace_to_toml(&sync_dir, &[team_col], &[local_env]).unwrap();

        let outcome = apply_import_from_toml(&store, &ws.id, &sync_dir, false).unwrap();
        assert!(outcome.applied);

        let merged_col = store.list_collections(&ws.id).unwrap().remove(0);
        let merged_req = &merged_col.requests[0];
        assert_eq!(merged_req.name, "Current User Profile");
        assert_eq!(merged_req.url, "https://api.example.com/v2/me?api_key=MY_LOCAL_QUERY_KEY");
        match &merged_req.auth {
            AuthConfig::Bearer { token } => assert_eq!(token, "MY_LOCAL_BEARER"),
            other => panic!("expected bearer auth, got {other:?}"),
        }
        assert_eq!(merged_req.headers[0].value, "MY_LOCAL_HDR");
        assert_eq!(merged_req.examples.len(), 1);
        assert_eq!(merged_req.examples[0].id, "ex-local");

        let merged_env = store.list_environments(&ws.id).unwrap().remove(0);
        assert_eq!(merged_env.variables[0].current_value, "my-laptop-override.local");
        assert_eq!(merged_env.variables[1].initial_value, "LOCAL_SECRET_INIT");
        assert_eq!(merged_env.variables[1].current_value, "LOCAL_SECRET_CURRENT");

        let _ = fs::remove_dir_all(&sync_dir);
        let _ = fs::remove_dir_all(&store_dir);
    }

    #[test]
    fn import_requires_confirmation_before_deleting_synced_items_and_never_deletes_local_only_data() {
        let sync_dir = temp_dir("delete-sync");
        let store_dir = temp_dir("delete-store");
        let store = LocalStore::open_at(&store_dir).unwrap();
        let ws = store.list_workspaces().unwrap().remove(0);

        let mut synced_col = Collection::new(&ws.id, "Team API");
        synced_col.id = "col-team".into();
        let mut r1 = RequestItem::new("Health", HttpMethod::Get, "https://api.example.com/health");
        r1.id = "req-h".into();
        let mut r2 = RequestItem::new("Legacy", HttpMethod::Get, "https://api.example.com/legacy");
        r2.id = "req-old".into();
        synced_col.requests = vec![r1.clone(), r2];

        let mut local_only_col = Collection::new(&ws.id, "Personal Scratch");
        local_only_col.id = "col-personal".into();
        store.upsert_collection(local_only_col.clone()).unwrap();

        // Initial sync registers col-team as synced
        export_workspace_to_toml(&sync_dir, &[synced_col.clone()], &[]).unwrap();
        let first = apply_import_from_toml(&store, &ws.id, &sync_dir, false).unwrap();
        assert!(first.applied);
        assert_eq!(store.list_collections(&ws.id).unwrap().len(), 2);

        // Team deletes req-old from col-team
        synced_col.requests = vec![r1];
        export_workspace_to_toml(&sync_dir, &[synced_col], &[]).unwrap();

        // Without confirm_deletions, import pauses and reports pending_deletions without mutating store
        let preview = apply_import_from_toml(&store, &ws.id, &sync_dir, false).unwrap();
        assert!(!preview.applied);
        assert_eq!(preview.pending_deletions.len(), 1);
        assert_eq!(preview.pending_deletions[0].kind, "request");
        assert_eq!(preview.pending_deletions[0].id, "req-old");
        let unchanged = store.get_collection(&ws.id, "col-team").unwrap().unwrap();
        assert_eq!(unchanged.requests.len(), 2);

        // With confirm_deletions = true, req-old is removed while Personal Scratch stays intact
        let confirmed = apply_import_from_toml(&store, &ws.id, &sync_dir, true).unwrap();
        assert!(confirmed.applied);
        assert_eq!(confirmed.deleted_items.len(), 1);
        let cols = store.list_collections(&ws.id).unwrap();
        assert_eq!(cols.len(), 2);
        assert!(cols.iter().any(|c| c.id == "col-personal"));
        assert_eq!(
            cols.iter().find(|c| c.id == "col-team").unwrap().requests.len(),
            1
        );

        let _ = fs::remove_dir_all(&sync_dir);
        let _ = fs::remove_dir_all(&store_dir);
    }

    #[test]
    fn import_rejects_conflict_markers_or_broken_toml_naming_file_without_changing_local_data() {
        let sync_dir = temp_dir("broken-sync");
        let store_dir = temp_dir("broken-store");
        let store = LocalStore::open_at(&store_dir).unwrap();
        let ws = store.list_workspaces().unwrap().remove(0);

        let mut existing = Collection::new(&ws.id, "Existing");
        existing.id = "col-keep".into();
        store.upsert_collection(existing).unwrap();

        let mut team_col = Collection::new(&ws.id, "Team");
        team_col.id = "col-team".into();
        let mut req = RequestItem::new("Login", HttpMethod::Post, "https://api.example.com/login");
        req.id = "req-login".into();
        team_col.requests = vec![req];
        export_workspace_to_toml(&sync_dir, &[team_col], &[]).unwrap();

        // Inject conflict marker into login.toml
        let login_path = sync_dir.join("team/login.toml");
        let raw = fs::read_to_string(&login_path).unwrap();
        fs::write(
            &login_path,
            format!("<<<<<<< HEAD\n{raw}\n=======\n{raw}\n>>>>>>> origin/main\n"),
        )
        .unwrap();

        let err = apply_import_from_toml(&store, &ws.id, &sync_dir, true).unwrap_err();
        let msg = err.to_string();
        assert!(msg.contains("team/login.toml"), "error must name file: {msg}");
        // Local data completely untouched
        let cols = store.list_collections(&ws.id).unwrap();
        assert_eq!(cols.len(), 1);
        assert_eq!(cols[0].id, "col-keep");

        // Replace with invalid TOML syntax
        fs::write(&login_path, "velloz_type = \"request\"\nbroken = [[\n").unwrap();
        let err2 = apply_import_from_toml(&store, &ws.id, &sync_dir, true).unwrap_err();
        let msg2 = err2.to_string();
        assert!(msg2.contains("team/login.toml"), "parse error must name file: {msg2}");
        assert_eq!(store.list_collections(&ws.id).unwrap().len(), 1);

        let _ = fs::remove_dir_all(&sync_dir);
        let _ = fs::remove_dir_all(&store_dir);
    }

    #[test]
    fn normalizes_pm_scripts_to_vz_on_toml_export_and_import() {
        let sync_dir = temp_dir("pm-to-vz-sync");
        let store_dir = temp_dir("pm-to-vz-store");
        let store = LocalStore::open_at(&store_dir).unwrap();
        let ws = store.list_workspaces().unwrap().remove(0);

        let mut req = RequestItem::new("Login", HttpMethod::Post, "https://{{host}}/login");
        req.id = "req-login".into();
        req.pre_request_script = "pm.environment.set('ts', String(Date.now()));".into();
        req.test_script = "var jsonData = pm.response.json();\nif (jsonData.token) {\n  pm.environment.set(\"token\", jsonData.token);\n}".into();

        let mut col = Collection::new(&ws.id, "Auth API");
        col.id = "col-auth".into();
        col.requests = vec![req];

        export_workspace_to_toml(&sync_dir, &[col], &[]).unwrap();
        let raw = fs::read_to_string(sync_dir.join("auth-api/login.toml")).unwrap();
        assert!(!raw.contains("pm.response"), "pm.response leaked in TOML: {raw}");
        assert!(!raw.contains("pm.environment"), "pm.environment leaked in TOML: {raw}");
        assert!(raw.contains("vz.response.json()"));
        assert!(raw.contains("vz.environment.set(\"token\", jsonData.token)"));

        let outcome = apply_import_from_toml(&store, &ws.id, &sync_dir, false).unwrap();
        assert!(outcome.applied);
        let imported = store.list_collections(&ws.id).unwrap().remove(0);
        assert!(imported.requests[0].test_script.contains("vz.response.json()"));
        assert!(imported.requests[0].test_script.contains("vz.environment.set"));
        assert!(!imported.requests[0].test_script.contains("pm."));

        let _ = fs::remove_dir_all(&sync_dir);
        let _ = fs::remove_dir_all(&store_dir);
    }
}
