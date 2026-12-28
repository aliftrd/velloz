use crate::models::{Collection, Folder, MockServerConfig, MockServerStatus, RequestItem, SavedExample};
use crate::storage::LocalStore;
use anyhow::Result;
use axum::{
    Router,
    body::Body,
    extract::Request,
    http::{HeaderName, HeaderValue, Method, StatusCode},
    response::Response,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MockHitEvent {
    pub mock_id: String,
    pub method: String,
    pub path: String,
    pub status: u16,
    pub example: Option<String>,
    pub duration_ms: u64,
    pub timestamp: DateTime<Utc>,
}

struct RunningMock {
    base_url: String,
    shutdown_tx: Option<oneshot::Sender<()>>,
}

/// Manages local Axum HTTP mock servers backed by Collection Saved Examples.
#[derive(Clone)]
pub struct MockServerManager {
    store: LocalStore,
    on_hit: Arc<dyn Fn(MockHitEvent) + Send + Sync>,
    running: Arc<Mutex<HashMap<String, RunningMock>>>,
}

impl MockServerManager {
    pub fn new<F>(store: LocalStore, on_hit: F) -> Self
    where
        F: Fn(MockHitEvent) + Send + Sync + 'static,
    {
        Self {
            store,
            on_hit: Arc::new(on_hit),
            running: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn list(&self, workspace_id: &str) -> Result<Vec<MockServerStatus>> {
        let cfgs = self.store.load_mocks(workspace_id)?;
        let guard = self.running.lock().unwrap();
        Ok(cfgs
            .into_iter()
            .map(|cfg| {
                let (running, base_url) = match guard.get(&cfg.id) {
                    Some(rm) => (true, rm.base_url.clone()),
                    None => (false, format!("http://127.0.0.1:{}", cfg.port)),
                };
                MockServerStatus {
                    config: cfg,
                    running,
                    base_url,
                    error: None,
                }
            })
            .collect())
    }

    pub async fn start(&self, mut cfg: MockServerConfig) -> Result<MockServerStatus> {
        if cfg.id.is_empty() {
            cfg.id = Uuid::new_v4().to_string();
        }
        self.stop(&cfg.id);

        let listener = tokio::net::TcpListener::bind(("127.0.0.1", cfg.port)).await?;
        let bound_port = listener.local_addr()?.port();
        cfg.port = bound_port;
        let saved = self.store.upsert_mock(cfg)?;
        let base_url = format!("http://127.0.0.1:{}", saved.port);

        let store = self.store.clone();
        let on_hit = self.on_hit.clone();
        let mock_cfg = saved.clone();

        let app = Router::new().fallback(move |req: Request| {
            let store = store.clone();
            let on_hit = on_hit.clone();
            let mock_cfg = mock_cfg.clone();
            async move { handle_mock_request(store, on_hit, mock_cfg, req).await }
        });

        let (tx, rx) = oneshot::channel::<()>();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async move {
                    let _ = rx.await;
                })
                .await;
        });

        self.running.lock().unwrap().insert(
            saved.id.clone(),
            RunningMock {
                base_url: base_url.clone(),
                shutdown_tx: Some(tx),
            },
        );

        Ok(MockServerStatus {
            config: saved,
            running: true,
            base_url,
            error: None,
        })
    }

    pub fn save(&self, cfg: MockServerConfig) -> Result<MockServerConfig> {
        self.store.upsert_mock(cfg)
    }

    pub fn stop(&self, id: &str) {
        if let Some(mut rm) = self.running.lock().unwrap().remove(id) {
            if let Some(tx) = rm.shutdown_tx.take() {
                let _ = tx.send(());
            }
        }
    }

    pub fn delete(&self, workspace_id: &str, id: &str) -> Result<()> {
        self.stop(id);
        self.store.delete_mock(workspace_id, id)
    }
}

async fn handle_mock_request(
    store: LocalStore,
    on_hit: Arc<dyn Fn(MockHitEvent) + Send + Sync>,
    cfg: MockServerConfig,
    req: Request,
) -> Response {
    let started = Instant::now();
    let method = req.method().as_str().to_string();
    let path = req.uri().path().to_string();

    if *req.method() == Method::OPTIONS {
        return cors_response(StatusCode::NO_CONTENT, "", "text/plain");
    }

    if cfg.delay_ms > 0 {
        tokio::time::sleep(Duration::from_millis(cfg.delay_ms)).await;
    }

    let code_hdr = req
        .headers()
        .get("x-mock-response-code")
        .and_then(|v| v.to_str().ok())
        .map(String::from);
    let name_hdr = req
        .headers()
        .get("x-mock-response-name")
        .and_then(|v| v.to_str().ok())
        .map(String::from);

    let Ok(Some(col)) = store.get_collection(&cfg.workspace_id, &cfg.collection_id) else {
        on_hit(MockHitEvent {
            mock_id: cfg.id,
            method,
            path,
            status: 404,
            example: None,
            duration_ms: started.elapsed().as_millis() as u64,
            timestamp: Utc::now(),
        });
        return cors_response(
            StatusCode::NOT_FOUND,
            r#"{"error":"Collection not found"}"#,
            "application/json",
        );
    };

    let norm = normalize_path(&path);
    let Some(matched_req) = find_matching_request(&col, &method, &norm) else {
        let msg = serde_json::json!({ "error": format!("No mock route matched {method} {path}") })
            .to_string();
        on_hit(MockHitEvent {
            mock_id: cfg.id,
            method,
            path,
            status: 404,
            example: None,
            duration_ms: started.elapsed().as_millis() as u64,
            timestamp: Utc::now(),
        });
        return cors_response(StatusCode::NOT_FOUND, &msg, "application/json");
    };

    if let Some(ex) = select_example(matched_req, code_hdr.as_deref(), name_hdr.as_deref()) {
        let status = StatusCode::from_u16(ex.status).unwrap_or(StatusCode::OK);
        let mut resp = cors_response(status, &ex.body, "application/json");
        for h in ex.headers.iter().filter(|h| h.enabled && !h.key.is_empty()) {
            if let (Ok(k), Ok(v)) = (
                HeaderName::from_bytes(h.key.as_bytes()),
                HeaderValue::from_str(&h.value),
            ) {
                resp.headers_mut().insert(k, v);
            }
        }
        on_hit(MockHitEvent {
            mock_id: cfg.id,
            method,
            path,
            status: status.as_u16(),
            example: Some(ex.name.clone()),
            duration_ms: started.elapsed().as_millis() as u64,
            timestamp: Utc::now(),
        });
        return resp;
    }

    let fallback = serde_json::json!({
        "mock": true,
        "request": matched_req.name,
        "method": method,
        "path": path,
    })
    .to_string();
    on_hit(MockHitEvent {
        mock_id: cfg.id,
        method,
        path,
        status: 200,
        example: Some("Default fallback".into()),
        duration_ms: started.elapsed().as_millis() as u64,
        timestamp: Utc::now(),
    });
    cors_response(StatusCode::OK, &fallback, "application/json")
}

fn cors_response(status: StatusCode, body: &str, content_type: &str) -> Response {
    Response::builder()
        .status(status)
        .header("Access-Control-Allow-Origin", "*")
        .header(
            "Access-Control-Allow-Methods",
            "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD",
        )
        .header("Access-Control-Allow-Headers", "*")
        .header("Content-Type", content_type)
        .body(Body::from(body.to_string()))
        .unwrap()
}

fn flatten_requests<'a>(col: &'a Collection) -> Vec<&'a RequestItem> {
    fn walk<'a>(folders: &'a [Folder], out: &mut Vec<&'a RequestItem>) {
        for f in folders {
            out.extend(f.requests.iter());
            walk(&f.folders, out);
        }
    }
    let mut out: Vec<&'a RequestItem> = col.requests.iter().collect();
    walk(&col.folders, &mut out);
    out
}

fn find_matching_request<'a>(
    col: &'a Collection,
    method: &str,
    incoming_path: &str,
) -> Option<&'a RequestItem> {
    for req in flatten_requests(col) {
        if !req.method.as_str().eq_ignore_ascii_case(method) {
            continue;
        }
        let pattern = extract_request_path(&req.url);
        if path_matches_pattern(&pattern, incoming_path) {
            return Some(req);
        }
    }
    None
}

fn extract_request_path(raw_url: &str) -> String {
    let mut cleaned = raw_url.trim();
    if cleaned.starts_with("{{") {
        if let Some(idx) = cleaned.find("}}") {
            cleaned = &cleaned[idx + 2..];
        }
    }
    if cleaned.contains("://") {
        if let Ok(parsed) = url::Url::parse(cleaned) {
            return normalize_path(parsed.path());
        }
    }
    if let Some(q_idx) = cleaned.find('?') {
        cleaned = &cleaned[..q_idx];
    }
    normalize_path(cleaned)
}

fn normalize_path(p: &str) -> String {
    let trimmed = p.trim();
    if trimmed.is_empty() || trimmed == "/" {
        return "/".to_string();
    }
    let with_slash = if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    };
    with_slash.trim_end_matches('/').to_string()
}

fn path_matches_pattern(pattern: &str, incoming: &str) -> bool {
    if pattern == incoming {
        return true;
    }
    let p_segs: Vec<&str> = pattern.trim_matches('/').split('/').collect();
    let i_segs: Vec<&str> = incoming.trim_matches('/').split('/').collect();
    if p_segs.len() != i_segs.len() {
        return false;
    }
    p_segs.iter().zip(i_segs.iter()).all(|(ps, is)| {
        ps.starts_with(':') || (ps.starts_with("{{") && ps.ends_with("}}")) || ps == is
    })
}

fn select_example<'a>(
    req: &'a RequestItem,
    code_hdr: Option<&str>,
    name_hdr: Option<&str>,
) -> Option<&'a SavedExample> {
    if req.examples.is_empty() {
        return None;
    }
    if let Some(name) = name_hdr.filter(|s| !s.is_empty()) {
        if let Some(ex) = req
            .examples
            .iter()
            .find(|e| e.name.eq_ignore_ascii_case(name))
        {
            return Some(ex);
        }
    }
    if let Some(code_str) = code_hdr.filter(|s| !s.is_empty()) {
        if let Ok(code) = code_str.trim().parse::<u16>() {
            if let Some(ex) = req.examples.iter().find(|e| e.status == code) {
                return Some(ex);
            }
        }
    }
    req.examples.first()
}

/// Finds the best saved example matching a method and path inside a collection.
pub fn match_mock_example<'a>(
    collection: &'a Collection,
    method: &str,
    path: &str,
) -> Option<&'a SavedExample> {
    let norm = normalize_path(path);
    let req = find_matching_request(collection, method, &norm)?;
    select_example(req, None, None)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{HttpMethod, RequestItem};

    #[test]
    fn matches_saved_example_and_param_routes() {
        let mut col = Collection::new("ws-1", "Mock API");
        let mut req = RequestItem::new("Get User", HttpMethod::Get, "{{baseUrl}}/users/:id");
        req.examples.push(SavedExample {
            id: "ex-1".into(),
            name: "200 OK".into(),
            status: 200,
            status_text: "OK".into(),
            headers: vec![],
            body: r#"{"id":42}"#.into(),
        });
        col.requests.push(req);

        let matched = match_mock_example(&col, "GET", "/users/42").unwrap();
        assert_eq!(matched.status, 200);
    }
}
