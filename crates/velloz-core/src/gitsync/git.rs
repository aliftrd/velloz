use super::{
    GitSyncState, PendingDeletion, STANDALONE_COLLECTION_ID, apply_import_from_toml,
    count_pending_export_changes, export_workspace_to_toml, has_conflict_markers,
    load_git_sync_state, repo_has_velloz_files, save_git_sync_state,
};
use crate::storage::LocalStore;
use anyhow::{Context, Result};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ConflictChoice {
    Ours,
    Theirs,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConflictItem {
    pub path: String,
    pub item_name: String,
    pub item_kind: String,
    pub ours_preview: String,
    pub theirs_preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitSyncStatus {
    pub configured: bool,
    pub repo_path: Option<String>,
    pub repo_url: Option<String>,
    pub branch: Option<String>,
    pub ahead_commits: usize,
    pub behind_commits: usize,
    pub unexported_changes: usize,
    pub pending_push_count: usize,
    pub pending_pull_count: usize,
    pub last_synced_at: Option<String>,
    pub pending_import: bool,
    pub merge_in_progress: bool,
    pub conflicts: Vec<ConflictItem>,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PullResult {
    pub status: String,
    pub imported_collections: usize,
    pub imported_environments: usize,
    pub deleted_items: Vec<PendingDeletion>,
    pub pending_deletions: Vec<PendingDeletion>,
    pub conflicts: Vec<ConflictItem>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PushResult {
    pub pushed_commits: usize,
    pub written_files: usize,
    pub removed_files: usize,
    pub message: String,
}

struct GitOutput {
    status_ok: bool,
    stdout: String,
    stderr: String,
}

fn run_git(cwd: Option<&Path>, args: &[&str]) -> Result<GitOutput> {
    let mut cmd = Command::new("git");
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    // Disable interactive terminal prompts so missing credentials fail cleanly instead of hanging.
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    cmd.args(args);
    let output = match cmd.output() {
        Ok(o) => o,
        Err(e) if e.kind() == ErrorKind::NotFound => {
            anyhow::bail!("Git belum terpasang. Install Git terlebih dahulu lalu coba lagi.");
        }
        Err(e) => return Err(e).context("gagal menjalankan git"),
    };
    Ok(GitOutput {
        status_ok: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
    })
}

fn classify_git_error(action: &str, stderr: &str, stdout: &str) -> anyhow::Error {
    let combined = format!("{stderr}\n{stdout}");
    let lower = combined.to_ascii_lowercase();
    if lower.contains("could not resolve host")
        || lower.contains("failed to connect")
        || lower.contains("network is unreachable")
        || lower.contains("connection refused")
        || lower.contains("timed out")
        || lower.contains("unable to access")
        || lower.contains("does not appear to be a git repository")
            && (lower.contains("http") || lower.contains("ssh") || lower.contains("file://"))
    {
        return anyhow::anyhow!(
            "Tidak dapat terhubung ke remote Git (offline atau repo tidak dapat dijangkau). Data lokal tetap aman; coba lagi nanti."
        );
    }
    if lower.contains("authentication failed")
        || lower.contains("permission denied")
        || lower.contains("could not read username")
        || lower.contains("could not read password")
        || lower.contains("terminal prompts disabled")
        || lower.contains("repository not found")
        || lower.contains("access denied")
    {
        return anyhow::anyhow!(
            "Belum login ke Git atau tidak memiliki akses ke repo ini. Pastikan kredensial Git atau SSH key Anda aktif."
        );
    }
    if lower.contains("non-fast-forward")
        || lower.contains("fetch first")
        || lower.contains("rejected")
    {
        return anyhow::anyhow!("Remote memiliki perubahan lebih baru. Pull dulu sebelum Push.");
    }
    let detail = stderr.trim();
    if detail.is_empty() {
        anyhow::anyhow!("Git gagal saat {action}: {}", stdout.trim())
    } else {
        anyhow::anyhow!("Git gagal saat {action}: {detail}")
    }
}

fn run_git_checked(cwd: Option<&Path>, args: &[&str], action: &str) -> Result<String> {
    let out = run_git(cwd, args)?;
    if !out.status_ok {
        return Err(classify_git_error(action, &out.stderr, &out.stdout));
    }
    Ok(out.stdout)
}

fn git_dir_path(repo: &Path) -> Result<PathBuf> {
    let raw = run_git_checked(Some(repo), &["rev-parse", "--git-dir"], "membaca git-dir")?;
    let p = PathBuf::from(raw.trim());
    Ok(if p.is_absolute() { p } else { repo.join(p) })
}

fn is_merge_in_progress(repo: &Path) -> bool {
    git_dir_path(repo)
        .map(|d| d.join("MERGE_HEAD").exists())
        .unwrap_or(false)
}

fn current_branch(repo: &Path) -> Option<String> {
    let out = run_git(Some(repo), &["symbolic-ref", "--short", "HEAD"]).ok()?;
    if out.status_ok {
        let name = out.stdout.trim();
        if !name.is_empty() {
            return Some(name.to_string());
        }
    }
    None
}

fn has_head_commit(repo: &Path) -> bool {
    run_git(Some(repo), &["rev-parse", "--verify", "HEAD"])
        .map(|o| o.status_ok)
        .unwrap_or(false)
}

fn resolve_upstream_ref(repo: &Path) -> Option<String> {
    if let Ok(out) = run_git(
        Some(repo),
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
    ) {
        if out.status_ok {
            let trimmed = out.stdout.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    if let Some(branch) = current_branch(repo) {
        let cand = format!("origin/{branch}");
        if run_git(Some(repo), &["rev-parse", "--verify", &cand])
            .map(|o| o.status_ok)
            .unwrap_or(false)
        {
            return Some(cand);
        }
    }
    for fallback in ["origin/main", "origin/master"] {
        if run_git(Some(repo), &["rev-parse", "--verify", fallback])
            .map(|o| o.status_ok)
            .unwrap_or(false)
        {
            return Some(fallback.to_string());
        }
    }
    None
}

fn has_remote_origin(repo: &Path) -> bool {
    run_git(Some(repo), &["remote", "get-url", "origin"])
        .map(|o| o.status_ok && !o.stdout.trim().is_empty())
        .unwrap_or(false)
}

fn commit_if_dirty(repo: &Path, message: &str) -> Result<bool> {
    let status = run_git_checked(Some(repo), &["status", "--porcelain"], "mengecek status repo")?;
    if status.trim().is_empty() {
        return Ok(false);
    }
    run_git_checked(Some(repo), &["add", "-A"], "staging perubahan")?;
    let has_name = run_git(Some(repo), &["config", "--get", "user.name"])
        .map(|o| o.status_ok && !o.stdout.trim().is_empty())
        .unwrap_or(false);
    let has_email = run_git(Some(repo), &["config", "--get", "user.email"])
        .map(|o| o.status_ok && !o.stdout.trim().is_empty())
        .unwrap_or(false);
    let mut args: Vec<&str> = Vec::new();
    if !has_name {
        args.extend(["-c", "user.name=Velloz"]);
    }
    if !has_email {
        args.extend(["-c", "user.email=velloz@local"]);
    }
    args.extend(["commit", "-m", message]);
    run_git_checked(Some(repo), &args, "membuat commit lokal")?;
    Ok(true)
}

fn commit_merge_resolution(repo: &Path) -> Result<()> {
    let has_name = run_git(Some(repo), &["config", "--get", "user.name"])
        .map(|o| o.status_ok && !o.stdout.trim().is_empty())
        .unwrap_or(false);
    let has_email = run_git(Some(repo), &["config", "--get", "user.email"])
        .map(|o| o.status_ok && !o.stdout.trim().is_empty())
        .unwrap_or(false);
    let mut args: Vec<&str> = Vec::new();
    if !has_name {
        args.extend(["-c", "user.name=Velloz"]);
    }
    if !has_email {
        args.extend(["-c", "user.email=velloz@local"]);
    }
    args.extend(["commit", "--no-edit"]);
    run_git_checked(Some(repo), &args, "menyelesaikan merge commit")?;
    Ok(())
}

fn parse_conflict_meta(content: &str, fallback_path: &str) -> (String, String) {
    if let Ok(val) = toml::from_str::<toml::Value>(content) {
        let name = val
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(fallback_path)
            .to_string();
        let kind = val
            .get("velloz_type")
            .and_then(|v| v.as_str())
            .unwrap_or("file")
            .to_string();
        return (name, kind);
    }
    (fallback_path.to_string(), "file".to_string())
}

fn read_stage_blob(repo: &Path, stage: u8, rel_path: &str) -> Option<String> {
    let spec = format!(":{stage}:{rel_path}");
    let out = run_git(Some(repo), &["show", &spec]).ok()?;
    out.status_ok.then_some(out.stdout)
}

fn list_conflicts(repo: &Path) -> Result<Vec<ConflictItem>> {
    let out = run_git_checked(
        Some(repo),
        &["diff", "--name-only", "--diff-filter=U"],
        "membaca daftar konflik",
    )?;
    let mut items = Vec::new();
    for line in out.lines() {
        let path = line.trim();
        if path.is_empty() {
            continue;
        }
        let ours = read_stage_blob(repo, 2, path).unwrap_or_default();
        let theirs = read_stage_blob(repo, 3, path).unwrap_or_default();
        let meta_src = if !ours.is_empty() { &ours } else { &theirs };
        let (item_name, item_kind) = parse_conflict_meta(meta_src, path);
        items.push(ConflictItem {
            path: path.to_string(),
            item_name,
            item_kind,
            ours_preview: ours,
            theirs_preview: theirs,
        });
    }
    Ok(items)
}

fn ahead_behind_counts(repo: &Path) -> (usize, usize) {
    if !has_head_commit(repo) {
        return (0, 0);
    }
    let Some(upstream) = resolve_upstream_ref(repo) else {
        let ahead = run_git(Some(repo), &["rev-list", "--count", "HEAD"])
            .ok()
            .filter(|o| o.status_ok)
            .and_then(|o| o.stdout.trim().parse::<usize>().ok())
            .unwrap_or(0);
        return (ahead, 0);
    };
    let range = format!("{upstream}...HEAD");
    if let Ok(out) = run_git(Some(repo), &["rev-list", "--left-right", "--count", &range]) {
        if out.status_ok {
            let mut parts = out.stdout.split_whitespace();
            let behind = parts
                .next()
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(0);
            let ahead = parts
                .next()
                .and_then(|s| s.parse::<usize>().ok())
                .unwrap_or(0);
            return (ahead, behind);
        }
    }
    (0, 0)
}

fn require_configured_repo(store: &LocalStore, workspace_id: &str) -> Result<(GitSyncState, PathBuf)> {
    let state = load_git_sync_state(store, workspace_id)?;
    let Some(ref raw_path) = state.repo_path else {
        anyhow::bail!("Repo Git belum diatur untuk workspace ini.");
    };
    let path = PathBuf::from(raw_path);
    if !path.exists() {
        anyhow::bail!("Folder repo Git tidak ditemukan: {}", path.display());
    }
    Ok((state, path))
}

/// Connects a workspace to a Git repository either by cloning `repo_url` or using an existing local clone.
pub fn git_sync_setup(
    store: &LocalStore,
    workspace_id: &str,
    repo_url: Option<&str>,
    local_path: Option<&str>,
) -> Result<GitSyncStatus> {
    // Verify git binary exists before doing anything.
    run_git_checked(None, &["--version"], "memeriksa Git")?;

    let trimmed_url = repo_url.map(str::trim).filter(|s| !s.is_empty());
    let trimmed_path = local_path.map(str::trim).filter(|s| !s.is_empty());

    let (repo_dir, resolved_url) = match (trimmed_url, trimmed_path) {
        (Some(url), opt_dir) => {
            let target = match opt_dir {
                Some(p) => PathBuf::from(p),
                None => store.root().join("git-repos").join(workspace_id),
            };
            if target.join(".git").exists() {
                let inside = run_git(Some(&target), &["rev-parse", "--is-inside-work-tree"])?;
                if !inside.status_ok {
                    anyhow::bail!("Folder {} bukan repo Git yang valid.", target.display());
                }
            } else {
                if let Some(parent) = target.parent() {
                    fs::create_dir_all(parent)?;
                }
                let target_str = target.to_string_lossy().to_string();
                run_git_checked(None, &["clone", "--", url, &target_str], "clone repo")?;
            }
            (target, Some(url.to_string()))
        }
        (None, Some(path_str)) => {
            let target = PathBuf::from(path_str);
            if !target.exists() {
                anyhow::bail!("Folder tidak ditemukan: {}", target.display());
            }
            let inside = run_git(Some(&target), &["rev-parse", "--is-inside-work-tree"])?;
            if !inside.status_ok || inside.stdout.trim() != "true" {
                anyhow::bail!(
                    "Folder {} bukan repo Git. Pilih folder yang sudah di-clone atau masukkan URL repo.",
                    target.display()
                );
            }
            let url = run_git(Some(&target), &["remote", "get-url", "origin"])
                .ok()
                .filter(|o| o.status_ok)
                .map(|o| o.stdout.trim().to_string())
                .filter(|s| !s.is_empty());
            (target, url)
        }
        (None, None) => {
            anyhow::bail!("Masukkan URL repo Git atau pilih folder repo yang sudah di-clone.");
        }
    };

    let mut state = load_git_sync_state(store, workspace_id)?;
    state.repo_path = Some(repo_dir.to_string_lossy().to_string());
    state.repo_url = resolved_url;
    // Mark pending_import when connecting to a repo that already holds team TOML files
    // so the first action must Pull/import rather than overwriting team files with local state.
    if state.last_synced_at.is_none() && repo_has_velloz_files(&repo_dir) {
        state.pending_import = true;
    }
    save_git_sync_state(store, workspace_id, &state)?;

    git_sync_status(store, workspace_id, false)
}

pub fn git_sync_disconnect(store: &LocalStore, workspace_id: &str) -> Result<()> {
    let prev = load_git_sync_state(store, workspace_id)?;
    let managed_root = store.root().join("git-repos");
    if let Some(ref p) = prev.repo_path {
        let repo_path = PathBuf::from(p);
        if repo_path.starts_with(&managed_root) && repo_path.exists() {
            let _ = fs::remove_dir_all(&repo_path);
        }
    }
    let state = GitSyncState::default();
    save_git_sync_state(store, workspace_id, &state)
}

pub fn git_sync_status(
    store: &LocalStore,
    workspace_id: &str,
    fetch_remote: bool,
) -> Result<GitSyncStatus> {
    let state = load_git_sync_state(store, workspace_id)?;
    let Some(ref raw_path) = state.repo_path else {
        return Ok(GitSyncStatus {
            configured: false,
            repo_path: None,
            repo_url: None,
            branch: None,
            ahead_commits: 0,
            behind_commits: 0,
            unexported_changes: 0,
            pending_push_count: 0,
            pending_pull_count: 0,
            last_synced_at: state.last_synced_at,
            pending_import: false,
            merge_in_progress: false,
            conflicts: Vec::new(),
            warning: None,
        });
    };

    let repo = PathBuf::from(raw_path);
    if !repo.exists() {
        return Ok(GitSyncStatus {
            configured: true,
            repo_path: Some(raw_path.clone()),
            repo_url: state.repo_url,
            branch: None,
            ahead_commits: 0,
            behind_commits: 0,
            unexported_changes: 0,
            pending_push_count: 0,
            pending_pull_count: 0,
            last_synced_at: state.last_synced_at,
            pending_import: state.pending_import,
            merge_in_progress: false,
            conflicts: Vec::new(),
            warning: Some(format!("Folder repo tidak ditemukan: {raw_path}")),
        });
    }

    let mut warning = None;
    if fetch_remote && has_remote_origin(&repo) {
        if let Err(e) = run_git_checked(Some(&repo), &["fetch", "origin"], "fetch dari remote") {
            warning = Some(e.to_string());
        }
    }

    let merge_in_progress = is_merge_in_progress(&repo);
    let conflicts = if merge_in_progress {
        list_conflicts(&repo).unwrap_or_default()
    } else {
        Vec::new()
    };
    let (ahead_commits, behind_commits) = ahead_behind_counts(&repo);

    let unexported_changes = if state.pending_import || merge_in_progress {
        0
    } else {
        let cols = store.list_collections(workspace_id).unwrap_or_default();
        let envs = store.list_environments(workspace_id).unwrap_or_default();
        count_pending_export_changes(&repo, &cols, &envs).unwrap_or(0)
    };

    let dirty_repo_files = run_git(Some(&repo), &["status", "--porcelain"])
        .ok()
        .filter(|o| o.status_ok)
        .map(|o| o.stdout.lines().filter(|l| !l.trim().is_empty()).count())
        .unwrap_or(0);

    let pending_push_count = ahead_commits + unexported_changes.max(dirty_repo_files);
    let pending_pull_count = if state.pending_import && behind_commits == 0 {
        1
    } else {
        behind_commits
    };

    Ok(GitSyncStatus {
        configured: true,
        repo_path: Some(raw_path.clone()),
        repo_url: state.repo_url,
        branch: current_branch(&repo),
        ahead_commits,
        behind_commits,
        unexported_changes,
        pending_push_count,
        pending_pull_count,
        last_synced_at: state.last_synced_at,
        pending_import: state.pending_import,
        merge_in_progress,
        conflicts,
        warning,
    })
}

/// Pulls team changes: commits local sync changes, fetches & merges remote, then imports into LocalStore.
/// Never pushes to remote.
pub fn git_sync_pull(
    store: &LocalStore,
    workspace_id: &str,
    confirm_deletions: bool,
) -> Result<PullResult> {
    let (mut state, repo) = require_configured_repo(store, workspace_id)?;

    if is_merge_in_progress(&repo) {
        let conflicts = list_conflicts(&repo)?;
        state.pending_import = true;
        save_git_sync_state(store, workspace_id, &state)?;
        return Ok(PullResult {
            status: "conflicts".to_string(),
            imported_collections: 0,
            imported_environments: 0,
            deleted_items: Vec::new(),
            pending_deletions: Vec::new(),
            conflicts,
            message: "Ada konflik merge yang belum diselesaikan.".to_string(),
        });
    }

    // Only export local app changes into the sync folder if this workspace has already synced
    // with this repo before. On a fresh connect (or when waiting to finish an import), never
    // overwrite or delete team TOML files in the repo before importing them.
    let should_export_local = state.last_synced_at.is_some() && !state.pending_import;
    if should_export_local {
        let cols = store.list_collections(workspace_id)?;
        let envs = store.list_environments(workspace_id)?;
        export_workspace_to_toml(&repo, &cols, &envs)?;
    }

    if !state.pending_import || state.last_synced_at.is_none() {
        commit_if_dirty(&repo, "velloz: local changes before pull")?;

        if has_remote_origin(&repo) {
            run_git_checked(Some(&repo), &["fetch", "origin"], "fetch dari remote")?;
        }

        if let Some(upstream) = resolve_upstream_ref(&repo) {
            if has_head_commit(&repo) {
                let merge = run_git(Some(&repo), &["merge", "--no-edit", &upstream])?;
                if !merge.status_ok {
                    if is_merge_in_progress(&repo) {
                        let conflicts = list_conflicts(&repo)?;
                        let count = conflicts.len();
                        state.pending_import = true;
                        save_git_sync_state(store, workspace_id, &state)?;
                        return Ok(PullResult {
                            status: "conflicts".to_string(),
                            imported_collections: 0,
                            imported_environments: 0,
                            deleted_items: Vec::new(),
                            pending_deletions: Vec::new(),
                            conflicts,
                            message: format!(
                                "Ditemukan {count} konflik. Pilih versi untuk tiap item atau batalkan Pull."
                            ),
                        });
                    }
                    return Err(classify_git_error(
                        "menggabungkan perubahan remote",
                        &merge.stderr,
                        &merge.stdout,
                    ));
                }
            } else {
                // Empty local repo with remote commits: fast-forward checkout remote branch.
                run_git_checked(Some(&repo), &["merge", "--ff-only", &upstream], "pull awal")?;
            }
        }

        state.pending_import = true;
        save_git_sync_state(store, workspace_id, &state)?;
    }

    let outcome = apply_import_from_toml(store, workspace_id, &repo, confirm_deletions)?;
    if !outcome.applied {
        return Ok(PullResult {
            status: "confirm_deletions".to_string(),
            imported_collections: 0,
            imported_environments: 0,
            deleted_items: Vec::new(),
            pending_deletions: outcome.pending_deletions,
            conflicts: Vec::new(),
            message: "Konfirmasi penghapusan data lokal sebelum menyelesaikan import.".to_string(),
        });
    }

    let mut fresh_state = load_git_sync_state(store, workspace_id)?;
    fresh_state.last_synced_at = Some(Utc::now().to_rfc3339());
    fresh_state.pending_import = false;
    save_git_sync_state(store, workspace_id, &fresh_state)?;

    Ok(PullResult {
        status: "ok".to_string(),
        imported_collections: outcome.imported_collections,
        imported_environments: outcome.imported_environments,
        deleted_items: outcome.deleted_items,
        pending_deletions: Vec::new(),
        conflicts: Vec::new(),
        message: format!(
            "Pull selesai: {} collection, {} environment di-import.",
            outcome.imported_collections, outcome.imported_environments
        ),
    })
}

/// Resolves per-item conflicts ("ours" or "theirs"), commits the merge, and imports into LocalStore.
pub fn git_sync_resolve_conflicts(
    store: &LocalStore,
    workspace_id: &str,
    choices: &HashMap<String, ConflictChoice>,
    confirm_deletions: bool,
) -> Result<PullResult> {
    let (_state, repo) = require_configured_repo(store, workspace_id)?;
    if !is_merge_in_progress(&repo) {
        anyhow::bail!("Tidak ada konflik merge yang aktif.");
    }

    let conflicts = list_conflicts(&repo)?;
    for c in &conflicts {
        if !choices.contains_key(&c.path) {
            anyhow::bail!("Belum memilih resolusi untuk {}", c.path);
        }
    }

    for c in &conflicts {
        let choice = &choices[&c.path];
        let stage = match choice {
            ConflictChoice::Ours => 2,
            ConflictChoice::Theirs => 3,
        };
        if read_stage_blob(&repo, stage, &c.path).is_some() {
            let flag = match choice {
                ConflictChoice::Ours => "--ours",
                ConflictChoice::Theirs => "--theirs",
            };
            run_git_checked(
                Some(&repo),
                &["checkout", flag, "--", &c.path],
                "memilih versi konflik",
            )?;
            let full = repo.join(&c.path);
            if let Ok(content) = fs::read_to_string(&full) {
                if has_conflict_markers(&content) {
                    anyhow::bail!("Masih ada conflict marker di {}", c.path);
                }
            }
            run_git_checked(Some(&repo), &["add", "--", &c.path], "menandai konflik selesai")?;
        } else {
            run_git_checked(
                Some(&repo),
                &["rm", "-f", "--", &c.path],
                "menghapus file konflik",
            )?;
        }
    }

    commit_merge_resolution(&repo)?;

    let outcome = apply_import_from_toml(store, workspace_id, &repo, confirm_deletions)?;
    if !outcome.applied {
        return Ok(PullResult {
            status: "confirm_deletions".to_string(),
            imported_collections: 0,
            imported_environments: 0,
            deleted_items: Vec::new(),
            pending_deletions: outcome.pending_deletions,
            conflicts: Vec::new(),
            message: "Konfirmasi penghapusan data lokal sebelum menyelesaikan import.".to_string(),
        });
    }

    let mut fresh_state = load_git_sync_state(store, workspace_id)?;
    fresh_state.last_synced_at = Some(Utc::now().to_rfc3339());
    fresh_state.pending_import = false;
    save_git_sync_state(store, workspace_id, &fresh_state)?;

    Ok(PullResult {
        status: "ok".to_string(),
        imported_collections: outcome.imported_collections,
        imported_environments: outcome.imported_environments,
        deleted_items: outcome.deleted_items,
        pending_deletions: Vec::new(),
        conflicts: Vec::new(),
        message: "Konflik diselesaikan dan perubahan berhasil di-import.".to_string(),
    })
}

/// Aborts an in-progress merge cleanly via `git merge --abort` without touching local app data.
pub fn git_sync_abort_pull(store: &LocalStore, workspace_id: &str) -> Result<()> {
    let (mut state, repo) = require_configured_repo(store, workspace_id)?;
    if is_merge_in_progress(&repo) {
        run_git_checked(Some(&repo), &["merge", "--abort"], "membatalkan merge")?;
    }
    state.pending_import = false;
    save_git_sync_state(store, workspace_id, &state)?;
    Ok(())
}

/// Exports app data to TOML, commits, and pushes to remote.
/// Rejects if a previous Pull has not been imported yet or if remote is ahead ("Pull dulu").
/// Never mutates app collections or environments, and never uses `--force`.
pub fn git_sync_push(store: &LocalStore, workspace_id: &str) -> Result<PushResult> {
    let (mut state, repo) = require_configured_repo(store, workspace_id)?;

    if state.pending_import || is_merge_in_progress(&repo) {
        anyhow::bail!(
            "Hasil Pull belum selesai di-import. Selesaikan Pull/import terlebih dahulu sebelum Push."
        );
    }

    if !has_remote_origin(&repo) {
        anyhow::bail!("Remote Git (origin) belum dikonfigurasi pada repo ini.");
    }

    run_git_checked(Some(&repo), &["fetch", "origin"], "fetch dari remote")?;
    let (_ahead, behind) = ahead_behind_counts(&repo);
    if behind > 0 {
        anyhow::bail!(
            "Remote lebih baru ({behind} commit). Pull dulu sebelum Push."
        );
    }

    let cols = store.list_collections(workspace_id)?;
    let envs = store.list_environments(workspace_id)?;
    let export = export_workspace_to_toml(&repo, &cols, &envs)?;

    let committed = commit_if_dirty(&repo, "velloz: sync collections and environments")?;
    let (ahead_now, _) = ahead_behind_counts(&repo);

    if ahead_now == 0 && !committed && resolve_upstream_ref(&repo).is_some() {
        return Ok(PushResult {
            pushed_commits: 0,
            written_files: export.written_files,
            removed_files: export.removed_files,
            message: "Sudah sinkron — tidak ada perubahan untuk di-push.".to_string(),
        });
    }

    if !has_head_commit(&repo) {
        return Ok(PushResult {
            pushed_commits: 0,
            written_files: 0,
            removed_files: 0,
            message: "Belum ada collection atau environment untuk di-push.".to_string(),
        });
    }

    run_git_checked(Some(&repo), &["push", "-u", "origin", "HEAD"], "push ke remote")?;

    state.synced_collection_ids = cols
        .iter()
        .filter(|c| c.id != STANDALONE_COLLECTION_ID)
        .map(|c| c.id.clone())
        .collect();
    state.synced_environment_ids = envs.iter().map(|e| e.id.clone()).collect();
    state.last_synced_at = Some(Utc::now().to_rfc3339());
    save_git_sync_state(store, workspace_id, &state)?;

    Ok(PushResult {
        pushed_commits: ahead_now.max(usize::from(committed)),
        written_files: export.written_files,
        removed_files: export.removed_files,
        message: "Perubahan berhasil di-push ke remote Git.".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AuthConfig, Collection, EnvVariable, Environment, HttpMethod, RequestItem};
    use uuid::Uuid;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("velloz-git-it-{label}-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn init_bare_remote(dir: &Path) {
        run_git_checked(None, &["init", "--bare", "-b", "main", &dir.to_string_lossy()], "init bare")
            .unwrap();
    }

    fn configure_repo_identity(repo: &Path, name: &str, email: &str) {
        run_git_checked(Some(repo), &["config", "user.name", name], "set name").unwrap();
        run_git_checked(Some(repo), &["config", "user.email", email], "set email").unwrap();
    }

    fn seed_bare_with_initial_readme(bare: &Path) {
        let seed = temp_dir("seed");
        run_git_checked(
            None,
            &["clone", &bare.to_string_lossy(), &seed.to_string_lossy()],
            "clone seed",
        )
        .unwrap();
        configure_repo_identity(&seed, "Seed", "seed@example.com");
        run_git_checked(Some(&seed), &["checkout", "-b", "main"], "checkout main").unwrap();
        fs::write(seed.join("README.md"), "# Shared Velloz API\n").unwrap();
        run_git_checked(Some(&seed), &["add", "README.md"], "add readme").unwrap();
        run_git_checked(Some(&seed), &["commit", "-m", "initial commit"], "commit").unwrap();
        run_git_checked(Some(&seed), &["push", "-u", "origin", "main"], "push seed").unwrap();
        let _ = fs::remove_dir_all(&seed);
    }

    #[test]
    fn bare_repo_two_clones_pull_never_pushes_push_blocked_when_behind_merges_and_conflicts() {
        let bare = temp_dir("bare");
        init_bare_remote(&bare);
        seed_bare_with_initial_readme(&bare);

        let store_a_dir = temp_dir("store-a");
        let store_b_dir = temp_dir("store-b");
        let clone_a = temp_dir("clone-a");
        let clone_b = temp_dir("clone-b");
        let _ = fs::remove_dir_all(&clone_a);
        let _ = fs::remove_dir_all(&clone_b);

        let store_a = LocalStore::open_at(&store_a_dir).unwrap();
        let store_b = LocalStore::open_at(&store_b_dir).unwrap();
        let ws_a = store_a.list_workspaces().unwrap().remove(0);
        let ws_b = store_b.list_workspaces().unwrap().remove(0);

        // Setup both laptops via URL clone
        let bare_url = bare.to_string_lossy().to_string();
        git_sync_setup(&store_a, &ws_a.id, Some(&bare_url), Some(&clone_a.to_string_lossy())).unwrap();
        git_sync_setup(&store_b, &ws_b.id, Some(&bare_url), Some(&clone_b.to_string_lossy())).unwrap();
        configure_repo_identity(&clone_a, "Alice", "alice@example.com");
        configure_repo_identity(&clone_b, "Bob", "bob@example.com");

        // Alice creates a collection with 2 requests and a secret, plus an environment with secret & current_value
        let mut req_users = RequestItem::new("Get Users", HttpMethod::Get, "https://{{host}}/users");
        req_users.id = "req-users".into();
        req_users.auth = AuthConfig::Bearer {
            token: "ALICE_SUPER_SECRET_TOKEN".into(),
        };
        let mut req_orders = RequestItem::new("Get Orders", HttpMethod::Get, "https://{{host}}/orders");
        req_orders.id = "req-orders".into();

        let mut col = Collection::new(&ws_a.id, "Core API");
        col.id = "col-core".into();
        col.requests = vec![req_users, req_orders];
        store_a.upsert_collection(col).unwrap();

        let mut env_a = Environment::new(&ws_a.id, "Staging");
        env_a.id = "env-stg".into();
        env_a.variables = vec![EnvVariable {
            id: "v-api".into(),
            key: "api_key".into(),
            initial_value: "ALICE_ENV_SECRET".into(),
            current_value: "ALICE_CURRENT_SECRET".into(),
            enabled: true,
            secret: true,
        }];
        store_a.upsert_environment(env_a).unwrap();

        // Pull on Alice must NOT push to bare remote
        let bare_head_before = run_git_checked(Some(&bare), &["rev-parse", "main"], "head").unwrap();
        let pull_a = git_sync_pull(&store_a, &ws_a.id, false).unwrap();
        assert_eq!(pull_a.status, "ok");
        // Wait: after Alice's first Pull against empty-of-velloz remote, Alice's local-only collection stays intact
        assert_eq!(store_a.list_collections(&ws_a.id).unwrap().len(), 1);
        let bare_head_after_pull = run_git_checked(Some(&bare), &["rev-parse", "main"], "head").unwrap();
        assert_eq!(bare_head_before, bare_head_after_pull, "Pull must never push to remote");

        // Now Alice pushes
        let push_a = git_sync_push(&store_a, &ws_a.id).unwrap();
        assert!(push_a.pushed_commits >= 1);

        // Verify NO secrets exist anywhere in sync folder OR full git commit history (`git log -p`)
        let history = run_git_checked(Some(&bare), &["log", "-p", "--all"], "git log -p").unwrap();
        for secret in ["ALICE_SUPER_SECRET_TOKEN", "ALICE_ENV_SECRET", "ALICE_CURRENT_SECRET"] {
            assert!(!history.contains(secret), "secret leaked in git history: {secret}");
        }

        // Bob pulls and receives Core API + Staging (with empty secrets), then sets Bob's own local secret
        let pull_b = git_sync_pull(&store_b, &ws_b.id, false).unwrap();
        assert_eq!(pull_b.status, "ok");
        assert_eq!(pull_b.imported_collections, 1);
        assert_eq!(pull_b.imported_environments, 1);
        let mut bob_env = store_b.list_environments(&ws_b.id).unwrap().remove(0);
        bob_env.variables[0].initial_value = "BOB_SECRET_INIT".into();
        bob_env.variables[0].current_value = "BOB_SECRET_CURRENT".into();
        store_b.upsert_environment(bob_env).unwrap();

        // Concurrent non-conflicting edits: Alice edits req-users, Bob edits req-orders
        let mut col_a = store_a.list_collections(&ws_a.id).unwrap().remove(0);
        col_a.requests[0].url = "https://{{host}}/v2/users".into();
        store_a.upsert_collection(col_a).unwrap();
        git_sync_push(&store_a, &ws_a.id).unwrap();

        let mut col_b = store_b.list_collections(&ws_b.id).unwrap().remove(0);
        col_b.requests[1].url = "https://{{host}}/v2/orders".into();
        store_b.upsert_collection(col_b).unwrap();

        // Bob tries to Push while behind -> MUST be rejected with "Pull dulu"
        let push_err = git_sync_push(&store_b, &ws_b.id).unwrap_err();
        assert!(
            push_err.to_string().contains("Pull dulu"),
            "expected 'Pull dulu', got: {push_err}"
        );

        // Bob pulls -> merges cleanly without conflict, keeps both edits AND Bob's local secret!
        let pull_b2 = git_sync_pull(&store_b, &ws_b.id, false).unwrap();
        assert_eq!(pull_b2.status, "ok");
        let merged_col_b = store_b.list_collections(&ws_b.id).unwrap().remove(0);
        assert_eq!(merged_col_b.requests[0].url, "https://{{host}}/v2/users");
        assert_eq!(merged_col_b.requests[1].url, "https://{{host}}/v2/orders");
        let merged_env_b = store_b.list_environments(&ws_b.id).unwrap().remove(0);
        assert_eq!(merged_env_b.variables[0].current_value, "BOB_SECRET_CURRENT");

        // Bob pushes merged state, Alice pulls so both are aligned
        git_sync_push(&store_b, &ws_b.id).unwrap();
        git_sync_pull(&store_a, &ws_a.id, false).unwrap();

        // Now BOTH Alice and Bob edit the SAME request (req-users) -> Conflict!
        let mut col_a2 = store_a.list_collections(&ws_a.id).unwrap().remove(0);
        col_a2.requests[0].url = "https://{{host}}/alice-users".into();
        store_a.upsert_collection(col_a2).unwrap();
        git_sync_push(&store_a, &ws_a.id).unwrap();

        let mut col_b2 = store_b.list_collections(&ws_b.id).unwrap().remove(0);
        col_b2.requests[0].url = "https://{{host}}/bob-users".into();
        store_b.upsert_collection(col_b2).unwrap();

        let conflict_pull = git_sync_pull(&store_b, &ws_b.id, false).unwrap();
        assert_eq!(conflict_pull.status, "conflicts");
        assert_eq!(conflict_pull.conflicts.len(), 1);
        assert_eq!(conflict_pull.conflicts[0].path, "core-api/get-users.toml");
        assert!(conflict_pull.conflicts[0].ours_preview.contains("bob-users"));
        assert!(conflict_pull.conflicts[0].theirs_preview.contains("alice-users"));

        // Push MUST be rejected while conflict/import is pending
        let blocked_push = git_sync_push(&store_b, &ws_b.id).unwrap_err();
        assert!(blocked_push.to_string().contains("Pull"));

        // Test Abort Pull first: leaves zero conflict markers and preserves Bob's local data
        git_sync_abort_pull(&store_b, &ws_b.id).unwrap();
        assert!(!is_merge_in_progress(&clone_b));
        let after_abort_raw = fs::read_to_string(clone_b.join("core-api/get-users.toml")).unwrap();
        assert!(!has_conflict_markers(&after_abort_raw));
        assert_eq!(
            store_b.list_collections(&ws_b.id).unwrap()[0].requests[0].url,
            "https://{{host}}/bob-users"
        );

        // Pull again -> same conflict -> resolve choosing Theirs ("punya tim")
        let conflict_pull2 = git_sync_pull(&store_b, &ws_b.id, false).unwrap();
        assert_eq!(conflict_pull2.status, "conflicts");
        let mut choices = HashMap::new();
        choices.insert("core-api/get-users.toml".to_string(), ConflictChoice::Theirs);
        let resolved = git_sync_resolve_conflicts(&store_b, &ws_b.id, &choices, false).unwrap();
        assert_eq!(resolved.status, "ok");
        assert!(!is_merge_in_progress(&clone_b));
        let resolved_raw = fs::read_to_string(clone_b.join("core-api/get-users.toml")).unwrap();
        assert!(!has_conflict_markers(&resolved_raw));
        assert_eq!(
            store_b.list_collections(&ws_b.id).unwrap()[0].requests[0].url,
            "https://{{host}}/alice-users"
        );

        // README.md untouched throughout
        assert_eq!(
            fs::read_to_string(clone_b.join("README.md")).unwrap(),
            "# Shared Velloz API\n"
        );

        let _ = fs::remove_dir_all(&bare);
        let _ = fs::remove_dir_all(&store_a_dir);
        let _ = fs::remove_dir_all(&store_b_dir);
        let _ = fs::remove_dir_all(&clone_a);
        let _ = fs::remove_dir_all(&clone_b);
    }

    #[test]
    fn offline_and_interrupted_operations_preserve_local_data_and_can_be_retried() {
        let bare = temp_dir("offline-bare");
        init_bare_remote(&bare);
        seed_bare_with_initial_readme(&bare);

        let store_dir = temp_dir("offline-store");
        let clone_dir = temp_dir("offline-clone");
        let _ = fs::remove_dir_all(&clone_dir);
        let store = LocalStore::open_at(&store_dir).unwrap();
        let ws = store.list_workspaces().unwrap().remove(0);

        git_sync_setup(
            &store,
            &ws.id,
            Some(&bare.to_string_lossy()),
            Some(&clone_dir.to_string_lossy()),
        )
        .unwrap();
        configure_repo_identity(&clone_dir, "Dev", "dev@example.com");

        let mut col = Collection::new(&ws.id, "Offline Test");
        col.id = "col-off".into();
        let mut req = RequestItem::new("Ping", HttpMethod::Get, "https://api.example.com/ping");
        req.id = "req-ping".into();
        col.requests = vec![req];
        store.upsert_collection(col).unwrap();

        // Simulate offline by pointing origin to an unreachable path/host
        run_git_checked(
            Some(&clone_dir),
            &["remote", "set-url", "origin", "file:///nonexistent-velloz-offline-remote"],
            "break remote",
        )
        .unwrap();

        assert!(git_sync_pull(&store, &ws.id, false).is_err());
        assert!(git_sync_push(&store, &ws.id).is_err());
        // Local app data is 100% intact
        assert_eq!(store.list_collections(&ws.id).unwrap().len(), 1);
        assert_eq!(
            store.list_collections(&ws.id).unwrap()[0].requests[0].url,
            "https://api.example.com/ping"
        );

        // Restore connectivity and retry Push -> succeeds cleanly!
        run_git_checked(
            Some(&clone_dir),
            &["remote", "set-url", "origin", &bare.to_string_lossy()],
            "restore remote",
        )
        .unwrap();
        let retried = git_sync_push(&store, &ws.id).unwrap();
        assert!(retried.pushed_commits >= 1);

        let _ = fs::remove_dir_all(&bare);
        let _ = fs::remove_dir_all(&store_dir);
        let _ = fs::remove_dir_all(&clone_dir);
    }

    #[test]
    fn unfinished_pull_import_blocks_push_until_import_completes() {
        let bare = temp_dir("pending-bare");
        init_bare_remote(&bare);
        seed_bare_with_initial_readme(&bare);

        let store_a_dir = temp_dir("pending-store-a");
        let store_b_dir = temp_dir("pending-store-b");
        let clone_a = temp_dir("pending-clone-a");
        let clone_b = temp_dir("pending-clone-b");
        let _ = fs::remove_dir_all(&clone_a);
        let _ = fs::remove_dir_all(&clone_b);

        let store_a = LocalStore::open_at(&store_a_dir).unwrap();
        let store_b = LocalStore::open_at(&store_b_dir).unwrap();
        let ws_a = store_a.list_workspaces().unwrap().remove(0);
        let ws_b = store_b.list_workspaces().unwrap().remove(0);

        let bare_url = bare.to_string_lossy().to_string();
        git_sync_setup(&store_a, &ws_a.id, Some(&bare_url), Some(&clone_a.to_string_lossy())).unwrap();
        git_sync_setup(&store_b, &ws_b.id, Some(&bare_url), Some(&clone_b.to_string_lossy())).unwrap();
        configure_repo_identity(&clone_a, "Alice", "alice@example.com");
        configure_repo_identity(&clone_b, "Bob", "bob@example.com");

        let mut col = Collection::new(&ws_a.id, "Billing");
        col.id = "col-bill".into();
        let mut r1 = RequestItem::new("One", HttpMethod::Get, "https://api.example.com/1");
        r1.id = "r1".into();
        let mut r2 = RequestItem::new("Two", HttpMethod::Get, "https://api.example.com/2");
        r2.id = "r2".into();
        col.requests = vec![r1.clone(), r2];
        store_a.upsert_collection(col.clone()).unwrap();
        git_sync_push(&store_a, &ws_a.id).unwrap();

        // Bob pulls initial 2 requests
        assert_eq!(git_sync_pull(&store_b, &ws_b.id, false).unwrap().status, "ok");

        // Alice deletes r2 and pushes
        col.requests = vec![r1];
        store_a.upsert_collection(col).unwrap();
        git_sync_push(&store_a, &ws_a.id).unwrap();

        // Bob pulls without confirming deletions -> pauses with pending_import = true
        let paused = git_sync_pull(&store_b, &ws_b.id, false).unwrap();
        assert_eq!(paused.status, "confirm_deletions");
        assert_eq!(paused.pending_deletions.len(), 1);

        // Push MUST be blocked until import is confirmed/finished
        let blocked = git_sync_push(&store_b, &ws_b.id).unwrap_err();
        assert!(blocked.to_string().contains("belum selesai di-import"));

        // Confirm deletions -> finishes import and unblocks Push
        let done = git_sync_pull(&store_b, &ws_b.id, true).unwrap();
        assert_eq!(done.status, "ok");
        assert_eq!(store_b.list_collections(&ws_b.id).unwrap()[0].requests.len(), 1);
        assert!(git_sync_push(&store_b, &ws_b.id).is_ok());

        let _ = fs::remove_dir_all(&bare);
        let _ = fs::remove_dir_all(&store_a_dir);
        let _ = fs::remove_dir_all(&store_b_dir);
        let _ = fs::remove_dir_all(&clone_a);
        let _ = fs::remove_dir_all(&clone_b);
    }

    #[test]
    fn first_pull_with_existing_local_collection_imports_team_repo_without_wiping_it() {
        let bare = temp_dir("firstpull-bare");
        init_bare_remote(&bare);
        seed_bare_with_initial_readme(&bare);

        let store_a_dir = temp_dir("firstpull-store-a");
        let store_b_dir = temp_dir("firstpull-store-b");
        let clone_a = temp_dir("firstpull-clone-a");
        let clone_b = temp_dir("firstpull-clone-b");
        let _ = fs::remove_dir_all(&clone_a);
        let _ = fs::remove_dir_all(&clone_b);

        let store_a = LocalStore::open_at(&store_a_dir).unwrap();
        let store_b = LocalStore::open_at(&store_b_dir).unwrap();
        let ws_a = store_a.list_workspaces().unwrap().remove(0);
        let ws_b = store_b.list_workspaces().unwrap().remove(0);

        let bare_url = bare.to_string_lossy().to_string();
        git_sync_setup(&store_a, &ws_a.id, Some(&bare_url), Some(&clone_a.to_string_lossy())).unwrap();
        configure_repo_identity(&clone_a, "Alice", "alice@example.com");

        // Alice pushes a collection + environment
        let mut team_col = Collection::new(&ws_a.id, "Fingerprint");
        team_col.id = "col-fp".into();
        let mut req = RequestItem::new("Login", HttpMethod::Post, "https://api.example.com/login");
        req.id = "req-login".into();
        team_col.requests = vec![req];
        store_a.upsert_collection(team_col).unwrap();
        let mut team_env = Environment::new(&ws_a.id, "Development");
        team_env.id = "env-dev".into();
        store_a.upsert_environment(team_env).unwrap();
        git_sync_push(&store_a, &ws_a.id).unwrap();

        // Bob ALREADY has a local-only collection before connecting the repo
        let mut local_col = Collection::new(&ws_b.id, "Local Scratch");
        local_col.id = "col-local".into();
        store_b.upsert_collection(local_col).unwrap();

        let status = git_sync_setup(
            &store_b,
            &ws_b.id,
            Some(&bare_url),
            Some(&clone_b.to_string_lossy()),
        )
        .unwrap();
        configure_repo_identity(&clone_b, "Bob", "bob@example.com");
        assert!(status.pending_import, "fresh connect on populated repo must require Pull first");
        assert!(status.pending_pull_count >= 1);
        assert!(git_sync_push(&store_b, &ws_b.id).is_err(), "Push before first Pull must be blocked");

        // Bob pulls -> receives Fingerprint + Development AND keeps Local Scratch intact!
        let pull = git_sync_pull(&store_b, &ws_b.id, false).unwrap();
        assert_eq!(pull.status, "ok");
        assert_eq!(pull.imported_collections, 1);
        assert_eq!(pull.imported_environments, 1);

        let bob_cols = store_b.list_collections(&ws_b.id).unwrap();
        assert_eq!(bob_cols.len(), 2);
        let fp = bob_cols.iter().find(|c| c.id == "col-fp").expect("Fingerprint must be imported");
        assert_eq!(fp.requests.len(), 1);
        assert!(bob_cols.iter().any(|c| c.id == "col-local"), "Local Scratch must stay intact");
        assert_eq!(store_b.list_environments(&ws_b.id).unwrap().len(), 1);

        let _ = fs::remove_dir_all(&bare);
        let _ = fs::remove_dir_all(&store_a_dir);
        let _ = fs::remove_dir_all(&store_b_dir);
        let _ = fs::remove_dir_all(&clone_a);
        let _ = fs::remove_dir_all(&clone_b);
    }
}
