use crate::models::{Workspace, WorkspaceMode};
use anyhow::{Context, Result};

/// Coordinates sync strategy across `personal`, `team`, `git`, and `hybrid` workspace modes.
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

pub fn store_device_token(account: &str, token: &str) -> Result<()> {
    let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account)
        .context("create OS keychain entry")?;
    entry
        .set_password(token)
        .context("save device token to OS keychain")?;
    Ok(())
}

pub fn load_device_token(account: &str) -> Result<Option<String>> {
    let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account)
        .context("create OS keychain entry")?;
    match entry.get_password() {
        Ok(pw) => Ok(Some(pw)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e).context("read device token from OS keychain"),
    }
}

pub fn delete_device_token(account: &str) -> Result<()> {
    let entry = keyring::Entry::new(KEYCHAIN_SERVICE, account)
        .context("create OS keychain entry")?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e).context("delete device token from OS keychain"),
    }
}
