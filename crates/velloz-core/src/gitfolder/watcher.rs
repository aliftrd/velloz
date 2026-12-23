use anyhow::Result;
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use tokio::sync::mpsc::UnboundedSender;

/// Starts a `notify` filesystem watcher on a workspace `.velloz` folder.
pub fn watch_git_folder(
    velloz_dir: &Path,
    tx: UnboundedSender<Event>,
) -> Result<RecommendedWatcher> {
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
        if let Ok(event) = res {
            let _ = tx.send(event);
        }
    })?;
    watcher.watch(velloz_dir, RecursiveMode::Recursive)?;
    Ok(watcher)
}
