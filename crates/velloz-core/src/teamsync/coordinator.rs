use crate::models::{Workspace, WorkspaceMode};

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
