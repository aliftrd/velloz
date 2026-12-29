use crate::models::{
    AuthConfig, BodyConfig, Collection, EnvVariable, Environment, Folder, HttpMethod, KeyValue,
    RequestItem, RequestSettings,
};
use crate::storage::secrets::{sanitize_collection_for_sync, sanitize_environment_for_sync};
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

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
        pre_request_script: req.pre_request_script.clone(),
        test_script: req.test_script.clone(),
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
        pre_request_script: folder.pre_request_script.clone(),
        test_script: folder.test_script.clone(),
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

/// Exports collections and environments into deterministic, secret-free TOML files.
/// Only writes files whose content changed, and only removes stale Velloz-managed `.toml` files.
pub fn export_workspace_to_toml(
    sync_root: &Path,
    collections: &[Collection],
    environments: &[Environment],
) -> Result<ExportReport> {
    fs::create_dir_all(sync_root).with_context(|| format!("create sync root {:?}", sync_root))?;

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
            pre_request_script: sanitized.pre_request_script.clone(),
            test_script: sanitized.test_script.clone(),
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
}
