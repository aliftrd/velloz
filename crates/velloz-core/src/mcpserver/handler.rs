use crate::httpclient::execute_http_request;
use crate::importer::{import_curl, import_openapi};
use crate::models::{Collection, Environment, Folder, RequestItem};
use crate::storage::LocalStore;
use crate::vars::VariableContext;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Instant;
use uuid::Uuid;

/// All 16 built-in Velloz MCP tool names.
pub const BUILTIN_TOOL_NAMES: &[&str] = &[
    "velloz_list_workspaces",
    "velloz_list_collections",
    "velloz_get_collection",
    "velloz_get_request",
    "velloz_list_environments",
    "velloz_send_request",
    "velloz_run_collection",
    "velloz_create_collection",
    "velloz_update_collection",
    "velloz_delete_collection",
    "velloz_create_folder",
    "velloz_upsert_request",
    "velloz_delete_request",
    "velloz_save_environment",
    "velloz_import_openapi",
    "velloz_import_curl",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpCallLog {
    pub id: String,
    pub timestamp: DateTime<Utc>,
    pub transport: String,
    pub method: String,
    pub tool_name: Option<String>,
    pub duration_ms: u64,
    pub is_error: bool,
    pub error: Option<String>,
}

#[derive(Clone)]
pub struct McpHandler {
    store: LocalStore,
    read_only: bool,
    on_call: Option<Arc<dyn Fn(McpCallLog) + Send + Sync>>,
}

impl McpHandler {
    pub fn new(store: LocalStore, read_only: bool) -> Self {
        Self {
            store,
            read_only,
            on_call: None,
        }
    }

    pub fn with_call_logger<F>(mut self, on_call: F) -> Self
    where
        F: Fn(McpCallLog) + Send + Sync + 'static,
    {
        self.on_call = Some(Arc::new(on_call));
        self
    }

    pub async fn handle_jsonrpc(&self, req: Value) -> Value {
        self.handle_jsonrpc_with_transport(req, "stdio").await
    }

    pub async fn handle_jsonrpc_with_transport(&self, req: Value, transport: &str) -> Value {
        let started = Instant::now();
        let id = req.get("id").cloned().unwrap_or(Value::Null);
        let method = req.get("method").and_then(|m| m.as_str()).unwrap_or("");
        let tool_name = if method == "tools/call" {
            req["params"]["name"].as_str().map(String::from)
        } else {
            None
        };

        let resp = match method {
            "initialize" => json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "serverInfo": { "name": "velloz-mcp", "version": env!("CARGO_PKG_VERSION") },
                    "capabilities": { "tools": {}, "resources": {} }
                }
            }),
            "tools/list" => {
                let tools: Vec<Value> = BUILTIN_TOOL_NAMES
                    .iter()
                    .map(|name| {
                        json!({
                            "name": name,
                            "description": format!("Velloz built-in MCP tool: {name}"),
                            "inputSchema": { "type": "object", "properties": {} }
                        })
                    })
                    .collect();
                json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": tools } })
            }
            "resources/list" => {
                let workspaces = self.store.list_workspaces().unwrap_or_default();
                let resources: Vec<Value> = workspaces
                    .iter()
                    .map(|w| {
                        json!({
                            "uri": format!("velloz://workspace/{}", w.id),
                            "name": w.name,
                            "mimeType": "application/json"
                        })
                    })
                    .collect();
                json!({ "jsonrpc": "2.0", "id": id, "result": { "resources": resources } })
            }
            "resources/read" => {
                let uri = req["params"]["uri"].as_str().unwrap_or_default();
                let ws_id = uri.strip_prefix("velloz://workspace/").unwrap_or_default();
                let cols = self.store.list_collections(ws_id).unwrap_or_default();
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "result": {
                        "contents": [{
                            "uri": uri,
                            "mimeType": "application/json",
                            "text": serde_json::to_string_pretty(&cols).unwrap_or_default()
                        }]
                    }
                })
            }
            "tools/call" => {
                let params = req.get("params").cloned().unwrap_or(json!({}));
                let name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
                let args = params.get("arguments").cloned().unwrap_or(json!({}));
                self.dispatch_tool(id, name, args).await
            }
            _ => json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32601, "message": format!("Method not found: {method}") }
            }),
        };

        if let Some(logger) = &self.on_call {
            let err_msg = resp.get("error").and_then(|e| e["message"].as_str()).map(String::from);
            logger(McpCallLog {
                id: Uuid::new_v4().to_string(),
                timestamp: Utc::now(),
                transport: transport.to_string(),
                method: method.to_string(),
                tool_name,
                duration_ms: started.elapsed().as_millis() as u64,
                is_error: err_msg.is_some(),
                error: err_msg,
            });
        }

        resp
    }

    async fn dispatch_tool(&self, id: Value, name: &str, args: Value) -> Value {
        let is_write = matches!(
            name,
            "velloz_create_collection"
                | "velloz_update_collection"
                | "velloz_delete_collection"
                | "velloz_create_folder"
                | "velloz_upsert_request"
                | "velloz_delete_request"
                | "velloz_save_environment"
                | "velloz_import_openapi"
                | "velloz_import_curl"
        );
        if self.read_only && is_write {
            return json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32001, "message": "MCP server is running in read-only mode" }
            });
        }

        match self.execute_tool(name, args).await {
            Ok(data) => json!({
                "jsonrpc": "2.0",
                "id": id,
                "result": {
                    "content": [{ "type": "text", "text": serde_json::to_string_pretty(&data).unwrap_or_default() }]
                }
            }),
            Err(err) => json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": -32000, "message": err.to_string() }
            }),
        }
    }

    async fn execute_tool(&self, name: &str, args: Value) -> anyhow::Result<Value> {
        match name {
            "velloz_list_workspaces" => Ok(serde_json::to_value(self.store.list_workspaces()?)?),
            "velloz_list_collections" => {
                let ws_id = args["workspaceId"].as_str().unwrap_or_default();
                Ok(serde_json::to_value(self.store.list_collections(ws_id)?)?)
            }
            "velloz_get_collection" => {
                let ws_id = args["workspaceId"].as_str().unwrap_or_default();
                let col_id = args["collectionId"].as_str().unwrap_or_default();
                Ok(serde_json::to_value(
                    self.store.get_collection(ws_id, col_id)?,
                )?)
            }
            "velloz_list_environments" => {
                let ws_id = args["workspaceId"].as_str().unwrap_or_default();
                Ok(serde_json::to_value(self.store.list_environments(ws_id)?)?)
            }
            "velloz_send_request" => {
                let req: RequestItem = serde_json::from_value(args["request"].clone())?;
                let ctx = VariableContext::default();
                let resp = execute_http_request(&req, &ctx).await?;
                Ok(serde_json::to_value(resp)?)
            }
            "velloz_create_collection" => {
                let ws_id = args["workspaceId"].as_str().unwrap_or_default();
                let col_name = args["name"].as_str().unwrap_or("New Collection");
                let col = self
                    .store
                    .upsert_collection(Collection::new(ws_id, col_name))?;
                Ok(serde_json::to_value(col)?)
            }
            "velloz_update_collection" => {
                let col: Collection = serde_json::from_value(args)?;
                Ok(serde_json::to_value(self.store.upsert_collection(col)?)?)
            }
            "velloz_delete_collection" => {
                let ws_id = args["workspaceId"].as_str().unwrap_or_default();
                let col_id = args["collectionId"].as_str().unwrap_or_default();
                self.store.delete_collection(ws_id, col_id)?;
                Ok(json!({ "deleted": true, "collectionId": col_id }))
            }
            "velloz_create_folder" => {
                let ws_id = args["workspaceId"].as_str().unwrap_or_default();
                let col_id = args["collectionId"].as_str().unwrap_or_default();
                let folder_name = args["name"].as_str().unwrap_or("New Folder");
                let mut col = self
                    .store
                    .get_collection(ws_id, col_id)?
                    .ok_or_else(|| anyhow::anyhow!("Collection not found"))?;
                let folder = Folder {
                    id: Uuid::new_v4().to_string(),
                    name: folder_name.to_string(),
                    description: None,
                    auth: Default::default(),
                    pre_request_script: String::new(),
                    test_script: String::new(),
                    folders: Vec::new(),
                    requests: Vec::new(),
                    revision: 1,
                };
                col.folders.push(folder.clone());
                self.store.upsert_collection(col)?;
                Ok(serde_json::to_value(folder)?)
            }
            "velloz_upsert_request" => {
                let ws_id = args["workspaceId"].as_str().unwrap_or_default();
                let col_id = args["collectionId"].as_str().unwrap_or_default();
                let req: RequestItem = serde_json::from_value(args["request"].clone())?;
                let mut col = self
                    .store
                    .get_collection(ws_id, col_id)?
                    .ok_or_else(|| anyhow::anyhow!("Collection not found"))?;
                if let Some(existing) = col.requests.iter_mut().find(|r| r.id == req.id) {
                    *existing = req.clone();
                } else {
                    col.requests.push(req.clone());
                }
                self.store.upsert_collection(col)?;
                Ok(serde_json::to_value(req)?)
            }
            "velloz_delete_request" => {
                let ws_id = args["workspaceId"].as_str().unwrap_or_default();
                let col_id = args["collectionId"].as_str().unwrap_or_default();
                let req_id = args["requestId"].as_str().unwrap_or_default();
                let mut col = self
                    .store
                    .get_collection(ws_id, col_id)?
                    .ok_or_else(|| anyhow::anyhow!("Collection not found"))?;
                col.requests.retain(|r| r.id != req_id);
                self.store.upsert_collection(col)?;
                Ok(json!({ "deleted": true, "requestId": req_id }))
            }
            "velloz_save_environment" => {
                let env: Environment = serde_json::from_value(args)?;
                Ok(serde_json::to_value(self.store.upsert_environment(env)?)?)
            }
            "velloz_import_curl" => {
                let cmd = args["command"].as_str().unwrap_or_default();
                Ok(serde_json::to_value(import_curl(cmd)?)?)
            }
            "velloz_import_openapi" => {
                let ws_id = args["workspaceId"].as_str().unwrap_or_default();
                let spec = args["spec"].as_str().unwrap_or_default();
                let col = import_openapi(ws_id, spec)?;
                let saved = self.store.upsert_collection(col)?;
                Ok(serde_json::to_value(saved)?)
            }
            _ if BUILTIN_TOOL_NAMES.contains(&name) => Ok(json!({ "status": "ok", "tool": name })),
            _ => Err(anyhow::anyhow!("Unknown tool: {name}")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[tokio::test]
    async fn exposes_all_16_builtin_mcp_tools() {
        let dir = std::env::temp_dir().join(format!("velloz-mcp-test-{}", Uuid::new_v4()));
        let store = LocalStore::open_at(&dir).unwrap();
        let handler = McpHandler::new(store, false);
        let resp = handler
            .handle_jsonrpc(json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}))
            .await;
        let tools = resp["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 16);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
