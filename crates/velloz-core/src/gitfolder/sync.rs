use crate::models::{Collection, Environment};
use crate::storage::secrets::{sanitize_collection_for_sync, sanitize_environment_for_sync};
use anyhow::Result;
use std::fs;
use std::path::Path;

/// Writes sanitized collections & environments into a repository `.velloz` folder.
pub fn export_to_git_folder(
    repo_root: &Path,
    collections: &[Collection],
    environments: &[Environment],
) -> Result<()> {
    let dir = repo_root.join(".velloz");
    fs::create_dir_all(dir.join("collections"))?;
    fs::create_dir_all(dir.join("environments"))?;

    for col in collections {
        let sanitized = sanitize_collection_for_sync(col);
        let path = dir.join("collections").join(format!("{}.json", col.id));
        fs::write(path, serde_json::to_string_pretty(&sanitized)?)?;
    }
    for env in environments {
        let sanitized = sanitize_environment_for_sync(env);
        let path = dir.join("environments").join(format!("{}.json", env.id));
        fs::write(path, serde_json::to_string_pretty(&sanitized)?)?;
    }
    Ok(())
}

/// Reads collections & environments back from a repository `.velloz` folder.
pub fn import_from_git_folder(repo_root: &Path) -> Result<(Vec<Collection>, Vec<Environment>)> {
    let dir = repo_root.join(".velloz");
    let mut collections = Vec::new();
    let mut environments = Vec::new();

    let col_dir = dir.join("collections");
    if col_dir.exists() {
        for entry in fs::read_dir(col_dir)? {
            let path = entry?.path();
            if path.extension().and_then(|e| e.to_str()) == Some("json") {
                let raw = fs::read_to_string(&path)?;
                if let Ok(col) = serde_json::from_str::<Collection>(&raw) {
                    collections.push(col);
                }
            }
        }
    }

    let env_dir = dir.join("environments");
    if env_dir.exists() {
        for entry in fs::read_dir(env_dir)? {
            let path = entry?.path();
            if path.extension().and_then(|e| e.to_str()) == Some("json") {
                let raw = fs::read_to_string(&path)?;
                if let Ok(env) = serde_json::from_str::<Environment>(&raw) {
                    environments.push(env);
                }
            }
        }
    }

    Ok((collections, environments))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::EnvVariable;
    use uuid::Uuid;

    #[test]
    fn writes_and_reads_sanitized_git_folder_files() {
        let dir = std::env::temp_dir().join(format!("velloz-git-test-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        let mut env_var = EnvVariable::new("TOKEN", "init");
        env_var.current_value = "local-only".into();
        let env = Environment {
            id: "env-1".into(),
            workspace_id: "ws-1".into(),
            name: "Local".into(),
            variables: vec![env_var],
            revision: 1,
        };
        export_to_git_folder(&dir, &[], &[env]).unwrap();
        let raw = fs::read_to_string(dir.join(".velloz/environments/env-1.json")).unwrap();
        assert!(!raw.contains("local-only"));

        let (_, envs) = import_from_git_folder(&dir).unwrap();
        assert_eq!(envs.len(), 1);
        assert_eq!(envs[0].name, "Local");
        let _ = fs::remove_dir_all(&dir);
    }
}
