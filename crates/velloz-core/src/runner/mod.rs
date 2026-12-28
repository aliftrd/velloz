use crate::httpclient::execute_http_request;
use crate::models::{Collection, Folder, RequestItem, RunnerItemResult, RunnerSummary};
use crate::storage::LocalStore;
use crate::vars::VariableContext;
use anyhow::Result;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
};
use std::time::Duration;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunOptions {
    pub run_id: Option<String>,
    pub workspace_id: String,
    pub collection_id: String,
    pub folder_id: Option<String>,
    pub environment_id: Option<String>,
    pub request_ids: Option<Vec<String>>,
    pub iterations: usize,
    pub delay_ms: u64,
    #[serde(default)]
    pub iteration_data: Vec<HashMap<String, String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunnerProgressEvent {
    pub run_id: String,
    pub done: usize,
    pub total: usize,
    pub finished: bool,
    pub cancelled: bool,
    pub last_result: Option<RunnerItemResult>,
}

/// Sequential Collection/Folder Runner with live progress streaming & cancellation.
#[derive(Clone)]
pub struct CollectionRunner {
    store: LocalStore,
    on_progress: Arc<dyn Fn(RunnerProgressEvent) + Send + Sync>,
    active_runs: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
}

impl CollectionRunner {
    pub fn new<F>(store: LocalStore, on_progress: F) -> Self
    where
        F: Fn(RunnerProgressEvent) + Send + Sync + 'static,
    {
        Self {
            store,
            on_progress: Arc::new(on_progress),
            active_runs: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn stop(&self, run_id: &str) -> bool {
        if let Some(flag) = self.active_runs.lock().unwrap().get(run_id) {
            flag.store(true, Ordering::SeqCst);
            return true;
        }
        false
    }

    pub async fn run(&self, opts: RunOptions) -> Result<RunnerSummary> {
        let run_id = opts
            .run_id
            .clone()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        let col = self
            .store
            .get_collection(&opts.workspace_id, &opts.collection_id)?
            .ok_or_else(|| anyhow::anyhow!("Collection not found"))?;

        let mut items = collect_run_requests(&col, opts.folder_id.as_deref());
        if let Some(ref filter) = opts.request_ids {
            if !filter.is_empty() {
                let set: HashSet<&str> = filter.iter().map(String::as_str).collect();
                items.retain(|r| set.contains(r.id.as_str()));
            }
        }
        if items.is_empty() {
            anyhow::bail!("No runnable HTTP/GraphQL requests in selection");
        }

        let iterations = if !opts.iteration_data.is_empty() {
            opts.iteration_data.len()
        } else {
            opts.iterations.max(1)
        };

        let cancel_flag = Arc::new(AtomicBool::new(false));
        self.active_runs
            .lock()
            .unwrap()
            .insert(run_id.clone(), cancel_flag.clone());

        let mut base_ctx = VariableContext::default();
        if let Ok(globals) = self.store.load_globals(&opts.workspace_id) {
            for v in globals.into_iter().filter(|v| v.enabled) {
                base_ctx
                    .globals
                    .insert(v.key.clone(), v.effective_value().to_string());
            }
        }
        for v in col.variables.iter().filter(|v| v.enabled) {
            base_ctx
                .collection
                .insert(v.key.clone(), v.effective_value().to_string());
        }
        if let Some(ref env_id) = opts.environment_id {
            if let Ok(envs) = self.store.list_environments(&opts.workspace_id) {
                if let Some(env) = envs.into_iter().find(|e| e.id == *env_id) {
                    for v in env.variables.into_iter().filter(|v| v.enabled) {
                        base_ctx
                            .environment
                            .insert(v.key.clone(), v.effective_value().to_string());
                    }
                }
            }
        }

        let started_at = Utc::now();
        let total = iterations * items.len();
        let mut done = 0usize;
        let mut results = Vec::with_capacity(total);
        let mut total_tests = 0usize;
        let mut passed_tests = 0usize;
        let mut failed_tests = 0usize;
        let mut error_count = 0usize;
        let mut cancelled = false;

        'outer: for iter_idx in 0..iterations {
            let mut ctx = base_ctx.clone();
            if let Some(row) = opts.iteration_data.get(iter_idx) {
                ctx.iteration_data = row.clone();
            }

            for req in &items {
                if cancel_flag.load(Ordering::SeqCst) {
                    cancelled = true;
                    break 'outer;
                }

                let item_res = match execute_http_request(req, &ctx).await {
                    Ok(resp) => {
                        for t in &resp.tests {
                            total_tests += 1;
                            if t.passed {
                                passed_tests += 1;
                            } else {
                                failed_tests += 1;
                            }
                        }
                        RunnerItemResult {
                            iteration: iter_idx + 1,
                            request_id: req.id.clone(),
                            request_name: req.name.clone(),
                            method: resp.resolved_method,
                            url: resp.resolved_url,
                            status: resp.status,
                            status_text: resp.status_text,
                            duration_ms: resp.timing.total_ms,
                            size_bytes: resp.size_bytes,
                            tests: resp.tests,
                            error: None,
                        }
                    }
                    Err(err) => {
                        error_count += 1;
                        RunnerItemResult {
                            iteration: iter_idx + 1,
                            request_id: req.id.clone(),
                            request_name: req.name.clone(),
                            method: req.method.as_str().to_string(),
                            url: req.url.clone(),
                            status: 0,
                            status_text: String::new(),
                            duration_ms: 0,
                            size_bytes: 0,
                            tests: Vec::new(),
                            error: Some(err.to_string()),
                        }
                    }
                };

                done += 1;
                results.push(item_res.clone());
                (self.on_progress)(RunnerProgressEvent {
                    run_id: run_id.clone(),
                    done,
                    total,
                    finished: false,
                    cancelled: false,
                    last_result: Some(item_res),
                });

                if opts.delay_ms > 0 && done < total {
                    tokio::time::sleep(Duration::from_millis(opts.delay_ms)).await;
                }
            }
        }

        self.active_runs.lock().unwrap().remove(&run_id);

        let finished_at = Utc::now();
        let duration_ms = (finished_at - started_at).num_milliseconds().max(0) as u64;
        let summary = RunnerSummary {
            run_id: run_id.clone(),
            workspace_id: opts.workspace_id,
            collection_id: col.id,
            collection_name: col.name,
            folder_id: opts.folder_id,
            iterations,
            started_at,
            finished_at,
            duration_ms,
            total_tests,
            passed_tests,
            failed_tests,
            error_count,
            cancelled,
            results,
        };

        let _ = self.store.append_collection_run(summary.clone());
        (self.on_progress)(RunnerProgressEvent {
            run_id,
            done,
            total,
            finished: true,
            cancelled,
            last_result: None,
        });

        Ok(summary)
    }
}

/// Flattens runnable requests (excluding WS/SSE) in execution order from a collection or targeted folder,
/// cascading Collection -> Folder -> Request pre-request & test scripts.
pub fn collect_run_requests(collection: &Collection, folder_id: Option<&str>) -> Vec<RequestItem> {
    fn is_runnable(req: &RequestItem) -> bool {
        !matches!(req.protocol.as_str(), "websocket" | "sse")
    }

    fn join_scripts(parts: &[&str]) -> String {
        parts
            .iter()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join("\n\n")
    }

    fn with_cascaded_scripts(
        req: &RequestItem,
        pre_chain: &[&str],
        test_chain: &[&str],
    ) -> RequestItem {
        let mut cloned = req.clone();
        let mut pre_parts = pre_chain.to_vec();
        pre_parts.push(&req.pre_request_script);
        cloned.pre_request_script = join_scripts(&pre_parts);

        let mut test_parts = test_chain.to_vec();
        test_parts.push(&req.test_script);
        cloned.test_script = join_scripts(&test_parts);
        cloned
    }

    fn walk_folder<'a>(
        folder: &'a Folder,
        pre_chain: &mut Vec<&'a str>,
        test_chain: &mut Vec<&'a str>,
        out: &mut Vec<RequestItem>,
    ) {
        pre_chain.push(&folder.pre_request_script);
        test_chain.push(&folder.test_script);
        for r in folder.requests.iter().filter(|r| is_runnable(r)) {
            out.push(with_cascaded_scripts(r, pre_chain, test_chain));
        }
        for sub in &folder.folders {
            walk_folder(sub, pre_chain, test_chain, out);
        }
        pre_chain.pop();
        test_chain.pop();
    }

    fn find_and_walk<'a>(
        folders: &'a [Folder],
        target: &str,
        pre_chain: &mut Vec<&'a str>,
        test_chain: &mut Vec<&'a str>,
        out: &mut Vec<RequestItem>,
    ) -> bool {
        for f in folders {
            if f.id == target {
                walk_folder(f, pre_chain, test_chain, out);
                return true;
            }
            pre_chain.push(&f.pre_request_script);
            test_chain.push(&f.test_script);
            if find_and_walk(&f.folders, target, pre_chain, test_chain, out) {
                return true;
            }
            pre_chain.pop();
            test_chain.pop();
        }
        false
    }

    let mut out = Vec::new();
    let mut pre_chain: Vec<&str> = vec![&collection.pre_request_script];
    let mut test_chain: Vec<&str> = vec![&collection.test_script];

    if let Some(fid) = folder_id {
        find_and_walk(&collection.folders, fid, &mut pre_chain, &mut test_chain, &mut out);
    } else {
        for r in collection.requests.iter().filter(|r| is_runnable(r)) {
            out.push(with_cascaded_scripts(r, &pre_chain, &test_chain));
        }
        for folder in &collection.folders {
            walk_folder(folder, &mut pre_chain, &mut test_chain, &mut out);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::HttpMethod;

    #[test]
    fn flattens_collection_requests_in_order() {
        let mut col = Collection::new("ws-1", "Demo");
        col.requests
            .push(RequestItem::new("Root", HttpMethod::Get, "https://example.com"));
        col.folders.push(Folder {
            id: "f-1".into(),
            name: "Auth".into(),
            description: None,
            auth: Default::default(),
            pre_request_script: String::new(),
            test_script: String::new(),
            folders: vec![],
            requests: vec![RequestItem::new(
                "Login",
                HttpMethod::Post,
                "https://example.com/login",
            )],
            revision: 1,
        });
        assert_eq!(collect_run_requests(&col, None).len(), 2);
        assert_eq!(collect_run_requests(&col, Some("f-1")).len(), 1);
    }
}
