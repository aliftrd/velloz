use crate::models::{
    ApiKeyLocation, AuthConfig, BodyConfig, Collection, EnvVariable, Environment, Folder,
    HttpMethod, KeyValue, RequestItem, SavedExample,
};
use anyhow::{Context, Result};
use serde_json::{Value, json};
use uuid::Uuid;

/// Shell-aware tokenizer for cURL commands (handles single/double quotes and escaped chars).
fn shell_split(input: &str) -> Vec<String> {
    let cleaned = input.replace("\\\r\n", " ").replace("\\\n", " ");
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut in_single = false;
    let mut in_double = false;
    let mut escaped = false;

    for ch in cleaned.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
            continue;
        }
        if ch == '\\' && !in_single {
            escaped = true;
            continue;
        }
        if ch == '\'' && !in_double {
            in_single = !in_single;
            continue;
        }
        if ch == '"' && !in_single {
            in_double = !in_double;
            continue;
        }
        if ch.is_whitespace() && !in_single && !in_double {
            if !current.is_empty() {
                tokens.push(std::mem::take(&mut current));
            }
            continue;
        }
        current.push(ch);
    }
    if !current.is_empty() {
        tokens.push(current);
    }
    tokens
}

/// Parses a cURL command (including `-X`, `-H`, `-d`/`--data-raw`, `--data-urlencode`, `-F`, `-u`, `-b`) into a `RequestItem`.
pub fn import_curl(command: &str) -> Result<RequestItem> {
    let tokens = shell_split(command);
    let mut method = HttpMethod::Get;
    let mut method_explicit = false;
    let mut url = String::new();
    let mut headers = Vec::new();
    let mut raw_body: Option<String> = None;
    let mut urlencoded: Vec<KeyValue> = Vec::new();
    let mut formdata: Vec<KeyValue> = Vec::new();
    let mut auth = AuthConfig::Inherit;

    let mut i = 0;
    while i < tokens.len() {
        match tokens[i].as_str() {
            "curl" | "-L" | "--location" | "-s" | "--silent" | "-i" | "--include" | "-k" | "--insecure" => {}
            "-X" | "--request" => {
                if let Some(m) = tokens.get(i + 1) {
                    method = HttpMethod::from_str_lossy(m);
                    method_explicit = true;
                    i += 1;
                }
            }
            "-H" | "--header" => {
                if let Some(h) = tokens.get(i + 1) {
                    if let Some((k, v)) = h.split_once(':') {
                        headers.push(KeyValue {
                            id: Uuid::new_v4().to_string(),
                            key: k.trim().to_string(),
                            value: v.trim().to_string(),
                            initial_value: String::new(),
                            description: None,
                            enabled: true,
                            is_file: false,
                            file_path: None,
                        });
                    }
                    i += 1;
                }
            }
            "-u" | "--user" => {
                if let Some(creds) = tokens.get(i + 1) {
                    let (u, p) = creds.split_once(':').unwrap_or((creds.as_str(), ""));
                    auth = AuthConfig::Basic {
                        username: u.to_string(),
                        password: p.to_string(),
                    };
                    i += 1;
                }
            }
            "-b" | "--cookie" => {
                if let Some(cookie) = tokens.get(i + 1) {
                    headers.push(KeyValue {
                        id: Uuid::new_v4().to_string(),
                        key: "Cookie".to_string(),
                        value: cookie.clone(),
                        initial_value: String::new(),
                        description: None,
                        enabled: true,
                        is_file: false,
                        file_path: None,
                    });
                    i += 1;
                }
            }
            "-d" | "--data" | "--data-raw" | "--data-binary" => {
                if let Some(d) = tokens.get(i + 1) {
                    raw_body = Some(d.clone());
                    if !method_explicit {
                        method = HttpMethod::Post;
                    }
                    i += 1;
                }
            }
            "--data-urlencode" => {
                if let Some(d) = tokens.get(i + 1) {
                    let (k, v) = d.split_once('=').unwrap_or((d.as_str(), ""));
                    urlencoded.push(KeyValue {
                        id: Uuid::new_v4().to_string(),
                        key: k.to_string(),
                        value: v.to_string(),
                        initial_value: String::new(),
                        description: None,
                        enabled: true,
                        is_file: false,
                        file_path: None,
                    });
                    if !method_explicit {
                        method = HttpMethod::Post;
                    }
                    i += 1;
                }
            }
            "-F" | "--form" => {
                if let Some(f) = tokens.get(i + 1) {
                    if let Some((k, v)) = f.split_once('=') {
                        let is_file = v.starts_with('@');
                        let cleaned = v.trim_start_matches('@').trim_matches('"').to_string();
                        formdata.push(KeyValue {
                            id: Uuid::new_v4().to_string(),
                            key: k.to_string(),
                            value: if is_file { String::new() } else { cleaned.clone() },
                            initial_value: String::new(),
                            description: None,
                            enabled: true,
                            is_file,
                            file_path: if is_file { Some(cleaned) } else { None },
                        });
                    }
                    if !method_explicit {
                        method = HttpMethod::Post;
                    }
                    i += 1;
                }
            }
            tok if tok.starts_with("http://") || tok.starts_with("https://") => {
                url = tok.to_string();
            }
            _ => {}
        }
        i += 1;
    }

    let mut req = RequestItem::new("Imported cURL", method, url);
    req.headers = headers;
    req.auth = auth;
    if !formdata.is_empty() {
        req.body = BodyConfig::FormData { entries: formdata };
    } else if !urlencoded.is_empty() {
        req.body = BodyConfig::UrlEncoded { entries: urlencoded };
    } else if let Some(content) = raw_body {
        req.body = BodyConfig::Raw {
            language: "json".to_string(),
            content,
        };
    }
    Ok(req)
}

/// Imports a Postman Collection v2.1 JSON payload into a Velloz `Collection`.
pub fn import_postman_collection(workspace_id: &str, raw_json: &str) -> Result<Collection> {
    let doc: Value = serde_json::from_str(raw_json).context("invalid Postman collection JSON")?;
    let name = doc["info"]["name"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or("Imported Collection");

    let mut col = Collection::new(workspace_id, name);
    col.description = doc["info"]["description"].as_str().map(String::from);
    col.auth = parse_pm_auth(&doc["auth"], AuthConfig::None);
    let (pre, test) = parse_pm_events(&doc["event"]);
    col.pre_request_script = pre;
    col.test_script = test;

    if let Some(vars) = doc["variable"].as_array() {
        for v in vars {
            if let Some(k) = v["key"].as_str() {
                let mut ev = EnvVariable::new(k, v["value"].as_str().unwrap_or_default());
                ev.enabled = !v["disabled"].as_bool().unwrap_or(false);
                col.variables.push(ev);
            }
        }
    }

    if let Some(items) = doc["item"].as_array() {
        for item in items {
            if item.get("request").is_some() && item["item"].as_array().is_none_or(|a| a.is_empty()) {
                col.requests.push(parse_pm_request_item(item));
            } else {
                col.folders.push(parse_pm_folder(item));
            }
        }
    }
    Ok(col)
}

fn parse_pm_folder(item: &Value) -> Folder {
    let (pre, test) = parse_pm_events(&item["event"]);
    let mut folder = Folder {
        id: Uuid::new_v4().to_string(),
        name: item["name"].as_str().unwrap_or("Folder").to_string(),
        description: item["description"].as_str().map(String::from),
        auth: parse_pm_auth(&item["auth"], AuthConfig::Inherit),
        pre_request_script: pre,
        test_script: test,
        folders: Vec::new(),
        requests: Vec::new(),
        revision: 1,
    };
    if let Some(children) = item["item"].as_array() {
        for ch in children {
            if ch.get("request").is_some() && ch["item"].as_array().is_none_or(|a| a.is_empty()) {
                folder.requests.push(parse_pm_request_item(ch));
            } else {
                folder.folders.push(parse_pm_folder(ch));
            }
        }
    }
    folder
}

fn parse_pm_request_item(item: &Value) -> RequestItem {
    let r = &item["request"];
    let name = item["name"].as_str().unwrap_or("Request");
    let method = HttpMethod::from_str_lossy(r["method"].as_str().unwrap_or("GET"));
    let (url, params) = parse_pm_url(&r["url"]);
    let mut req = RequestItem::new(name, method, url);
    req.params = params;
    req.description = r["description"].as_str().map(String::from);
    req.auth = parse_pm_auth(&r["auth"], AuthConfig::Inherit);
    let (pre, test) = parse_pm_events(&item["event"]);
    req.pre_request_script = pre;
    req.test_script = test;

    if let Some(hdrs) = r["header"].as_array() {
        for h in hdrs {
            req.headers.push(KeyValue {
                id: Uuid::new_v4().to_string(),
                key: h["key"].as_str().unwrap_or_default().to_string(),
                value: h["value"].as_str().unwrap_or_default().to_string(),
                initial_value: String::new(),
                description: h["description"].as_str().map(String::from),
                enabled: !h["disabled"].as_bool().unwrap_or(false),
                is_file: false,
                file_path: None,
            });
        }
    }

    if let Some(body) = r.get("body") {
        match body["mode"].as_str().unwrap_or("none") {
            "raw" => {
                let lang = body["options"]["raw"]["language"]
                    .as_str()
                    .unwrap_or("json")
                    .to_string();
                req.body = BodyConfig::Raw {
                    language: lang,
                    content: body["raw"].as_str().unwrap_or_default().to_string(),
                };
            }
            "urlencoded" => {
                let entries = body["urlencoded"]
                    .as_array()
                    .map(|arr| {
                        arr.iter()
                            .map(|kv| KeyValue {
                                id: Uuid::new_v4().to_string(),
                                key: kv["key"].as_str().unwrap_or_default().to_string(),
                                value: kv["value"].as_str().unwrap_or_default().to_string(),
                                initial_value: String::new(),
                                description: kv["description"].as_str().map(String::from),
                                enabled: !kv["disabled"].as_bool().unwrap_or(false),
                                is_file: false,
                                file_path: None,
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                req.body = BodyConfig::UrlEncoded { entries };
            }
            "formdata" => {
                let entries = body["formdata"]
                    .as_array()
                    .map(|arr| {
                        arr.iter()
                            .map(|kv| {
                                let is_file = kv["type"].as_str() == Some("file");
                                KeyValue {
                                    id: Uuid::new_v4().to_string(),
                                    key: kv["key"].as_str().unwrap_or_default().to_string(),
                                    value: kv["value"].as_str().unwrap_or_default().to_string(),
                                    initial_value: String::new(),
                                    description: kv["description"].as_str().map(String::from),
                                    enabled: !kv["disabled"].as_bool().unwrap_or(false),
                                    is_file,
                                    file_path: kv["src"].as_str().map(String::from),
                                }
                            })
                            .collect()
                    })
                    .unwrap_or_default();
                req.body = BodyConfig::FormData { entries };
            }
            "graphql" => {
                req.protocol = "graphql".to_string();
                req.body = BodyConfig::Graphql {
                    query: body["graphql"]["query"].as_str().unwrap_or_default().to_string(),
                    variables: body["graphql"]["variables"]
                        .as_str()
                        .unwrap_or("{}")
                        .to_string(),
                    operation_name: None,
                };
            }
            _ => {}
        }
    }

    if let Some(responses) = item["response"].as_array() {
        for ex in responses {
            let headers = ex["header"]
                .as_array()
                .map(|arr| {
                    arr.iter()
                        .map(|h| KeyValue {
                            id: Uuid::new_v4().to_string(),
                            key: h["key"].as_str().unwrap_or_default().to_string(),
                            value: h["value"].as_str().unwrap_or_default().to_string(),
                            initial_value: String::new(),
                            description: None,
                            enabled: true,
                            is_file: false,
                            file_path: None,
                        })
                        .collect()
                })
                .unwrap_or_default();
            req.examples.push(SavedExample {
                id: Uuid::new_v4().to_string(),
                name: ex["name"].as_str().unwrap_or("Example").to_string(),
                status: ex["code"].as_u64().unwrap_or(200) as u16,
                status_text: ex["status"].as_str().unwrap_or("OK").to_string(),
                headers,
                body: ex["body"].as_str().unwrap_or_default().to_string(),
            });
        }
    }

    req
}

fn parse_pm_url(val: &Value) -> (String, Vec<KeyValue>) {
    if let Some(s) = val.as_str() {
        return (s.to_string(), Vec::new());
    }
    let raw = val["raw"].as_str().unwrap_or_default().to_string();
    let params = val["query"]
        .as_array()
        .map(|arr| {
            arr.iter()
                .map(|q| KeyValue {
                    id: Uuid::new_v4().to_string(),
                    key: q["key"].as_str().unwrap_or_default().to_string(),
                    value: q["value"].as_str().unwrap_or_default().to_string(),
                    initial_value: String::new(),
                    description: q["description"].as_str().map(String::from),
                    enabled: !q["disabled"].as_bool().unwrap_or(false),
                    is_file: false,
                    file_path: None,
                })
                .collect()
        })
        .unwrap_or_default();
    (raw, params)
}

fn parse_pm_auth(val: &Value, default: AuthConfig) -> AuthConfig {
    let Some(t) = val["type"].as_str() else {
        return default;
    };
    let find = |arr: &Value, key: &str| -> String {
        arr.as_array()
            .and_then(|a| {
                a.iter()
                    .find(|x| x["key"].as_str() == Some(key))
                    .and_then(|x| x["value"].as_str())
            })
            .unwrap_or_default()
            .to_string()
    };
    match t {
        "noauth" | "none" => AuthConfig::None,
        "bearer" => AuthConfig::Bearer {
            token: find(&val["bearer"], "token"),
        },
        "basic" => AuthConfig::Basic {
            username: find(&val["basic"], "username"),
            password: find(&val["basic"], "password"),
        },
        "apikey" => AuthConfig::ApiKey {
            key: find(&val["apikey"], "key"),
            value: find(&val["apikey"], "value"),
            location: if find(&val["apikey"], "in") == "query" {
                ApiKeyLocation::Query
            } else {
                ApiKeyLocation::Header
            },
        },
        _ => default,
    }
}

fn parse_pm_events(val: &Value) -> (String, String) {
    let mut pre = String::new();
    let mut test = String::new();
    if let Some(events) = val.as_array() {
        for ev in events {
            let lines = ev["script"]["exec"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter_map(|x| x.as_str())
                        .collect::<Vec<_>>()
                        .join("\n")
                })
                .unwrap_or_default();
            match ev["listen"].as_str() {
                Some("prerequest") => pre = lines,
                Some("test") => test = lines,
                _ => {}
            }
        }
    }
    (pre, test)
}

/// Imports a Postman Environment JSON file into a Velloz `Environment`.
pub fn import_postman_environment(workspace_id: &str, raw_json: &str) -> Result<Environment> {
    let doc: Value = serde_json::from_str(raw_json).context("invalid Postman environment JSON")?;
    let name = doc["name"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or("Imported Environment");
    let mut env = Environment::new(workspace_id, name);
    if let Some(values) = doc["values"].as_array() {
        for v in values {
            if let Some(k) = v["key"].as_str() {
                let mut ev = EnvVariable::new(k, v["value"].as_str().unwrap_or_default());
                ev.enabled = v["enabled"].as_bool().unwrap_or(true);
                ev.secret = v["type"].as_str() == Some("secret");
                env.variables.push(ev);
            }
        }
    }
    Ok(env)
}

/// Exports a Velloz `Environment` as Postman Environment JSON.
pub fn export_postman_environment(env: &Environment) -> Result<String> {
    let values: Vec<Value> = env
        .variables
        .iter()
        .map(|v| {
            json!({
                "key": v.key,
                "value": v.effective_value(),
                "type": if v.secret { "secret" } else { "default" },
                "enabled": v.enabled
            })
        })
        .collect();
    let payload = json!({
        "id": env.id,
        "name": env.name,
        "values": values,
        "_postman_variable_scope": "environment"
    });
    Ok(serde_json::to_string_pretty(&payload)?)
}

/// Imports an OpenAPI 3.x spec (JSON or YAML) into a Velloz `Collection`.
pub fn import_openapi(workspace_id: &str, raw: &str) -> Result<Collection> {
    let doc: serde_yaml::Value =
        serde_yaml::from_str(raw).context("failed to parse OpenAPI JSON/YAML")?;
    let title = doc
        .get("info")
        .and_then(|i| i.get("title"))
        .and_then(|t| t.as_str())
        .unwrap_or("Imported OpenAPI");

    let mut col = Collection::new(workspace_id, title);
    let base_url = doc
        .get("servers")
        .and_then(|s| s.as_sequence())
        .and_then(|arr| arr.first())
        .and_then(|srv| srv.get("url"))
        .and_then(|u| u.as_str())
        .unwrap_or("https://api.example.com");

    if let Some(paths) = doc.get("paths").and_then(|p| p.as_mapping()) {
        for (path_val, ops_val) in paths {
            let Some(path_str) = path_val.as_str() else {
                continue;
            };
            let Some(ops) = ops_val.as_mapping() else {
                continue;
            };
            for (method_val, op_obj) in ops {
                let Some(method_str) = method_val.as_str() else {
                    continue;
                };
                let method = match method_str.to_uppercase().as_str() {
                    "GET" => HttpMethod::Get,
                    "POST" => HttpMethod::Post,
                    "PUT" => HttpMethod::Put,
                    "PATCH" => HttpMethod::Patch,
                    "DELETE" => HttpMethod::Delete,
                    "HEAD" => HttpMethod::Head,
                    "OPTIONS" => HttpMethod::Options,
                    _ => continue,
                };
                let summary = op_obj
                    .get("summary")
                    .and_then(|s| s.as_str())
                    .unwrap_or(path_str);
                col.requests.push(RequestItem::new(
                    summary,
                    method,
                    format!("{}{}", base_url.trim_end_matches('/'), path_str),
                ));
            }
        }
    }
    Ok(col)
}

/// Exports a Velloz `Collection` as Postman Collection v2.1 JSON (including folders & headers).
pub fn export_postman_v21(collection: &Collection) -> Result<String> {
    fn map_req(r: &RequestItem) -> Value {
        let headers: Vec<Value> = r
            .headers
            .iter()
            .map(|h| {
                json!({
                    "key": h.key,
                    "value": h.value,
                    "disabled": !h.enabled
                })
            })
            .collect();
        json!({
            "name": r.name,
            "request": {
                "method": r.method.as_str(),
                "header": headers,
                "url": { "raw": r.url }
            }
        })
    }

    fn map_folder(f: &Folder) -> Value {
        let mut items: Vec<Value> = f.folders.iter().map(map_folder).collect();
        items.extend(f.requests.iter().map(map_req));
        json!({
            "name": f.name,
            "item": items
        })
    }

    let mut items: Vec<Value> = collection.folders.iter().map(map_folder).collect();
    items.extend(collection.requests.iter().map(map_req));

    let payload = json!({
        "info": {
            "_postman_id": collection.id,
            "name": collection.name,
            "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
        },
        "item": items
    });
    Ok(serde_json::to_string_pretty(&payload)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn imports_curl_openapi_and_postman() {
        let req = import_curl(
            "curl -X POST 'https://api.velloz.dev/items' -H 'Content-Type: application/json' -u 'alice:secret' -d '{\"a\":1}'",
        )
        .unwrap();
        assert_eq!(req.method, HttpMethod::Post);
        assert_eq!(req.url, "https://api.velloz.dev/items");
        assert!(matches!(req.auth, AuthConfig::Basic { .. }));

        let spec = "openapi: 3.0.0\ninfo:\n  title: Pet API\npaths:\n  /pets:\n    get:\n      summary: List Pets\n";
        let col = import_openapi("ws-1", spec).unwrap();
        assert_eq!(col.name, "Pet API");
        assert_eq!(col.requests.len(), 1);

        let exported = export_postman_v21(&col).unwrap();
        let reimported = import_postman_collection("ws-1", &exported).unwrap();
        assert_eq!(reimported.name, "Pet API");
        assert_eq!(reimported.requests.len(), 1);
    }
}
