use crate::models::{
    ApiKeyLocation, AuthConfig, BodyConfig, Collection, EnvVariable, Environment, Folder,
    HttpMethod, KeyValue, RequestItem, SavedExample,
};
use crate::storage::secrets::{
    sanitize_collection_for_sync, sanitize_environment_for_sync,
};
use anyhow::{Context, Result};
use regex::Regex;
use serde::Serialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet};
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
            "file" => {
                req.body = BodyConfig::Binary {
                    file_path: body["file"]["src"].as_str().unwrap_or_default().to_string(),
                };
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
        "oauth2" => {
            let opt = |k: &str| {
                let v = find(&val["oauth2"], k);
                (!v.is_empty()).then_some(v)
            };
            AuthConfig::OAuth2 {
                grant_type: find(&val["oauth2"], "grant_type"),
                token_url: find(&val["oauth2"], "accessTokenUrl"),
                auth_url: opt("authUrl"),
                client_id: find(&val["oauth2"], "clientId"),
                client_secret: opt("clientSecret"),
                scope: opt("scope"),
                header_prefix: opt("headerPrefix"),
                access_token: opt("accessToken"),
            }
        }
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
                Some("prerequest") => pre = crate::gitsync::normalize_script_to_vz(&lines),
                Some("test") => test = crate::gitsync::normalize_script_to_vz(&lines),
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

/// Exports a Velloz `Environment` as sanitized Postman Environment JSON.
pub fn export_postman_environment(env: &Environment) -> Result<String> {
    let env = sanitize_environment_for_sync(env);
    let values: Vec<Value> = env
        .variables
        .iter()
        .map(|v| {
            json!({
                "key": v.key,
                "value": v.initial_value,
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

/// Exports a Velloz `Collection` as sanitized Postman Collection v2.1 JSON.
pub fn export_postman_v21(collection: &Collection) -> Result<String> {
    fn map_auth(auth: &AuthConfig) -> Option<Value> {
        match auth {
            AuthConfig::Inherit => None,
            AuthConfig::None => Some(json!({ "type": "noauth" })),
            AuthConfig::Bearer { token } => Some(json!({
                "type": "bearer",
                "bearer": [{ "key": "token", "value": token, "type": "string" }]
            })),
            AuthConfig::Basic { username, password } => Some(json!({
                "type": "basic",
                "basic": [
                    { "key": "username", "value": username, "type": "string" },
                    { "key": "password", "value": password, "type": "string" }
                ]
            })),
            AuthConfig::ApiKey {
                key,
                value,
                location,
            } => Some(json!({
                "type": "apikey",
                "apikey": [
                    { "key": "key", "value": key, "type": "string" },
                    { "key": "value", "value": value, "type": "string" },
                    { "key": "in", "value": if *location == ApiKeyLocation::Query { "query" } else { "header" }, "type": "string" }
                ]
            })),
            AuthConfig::OAuth2 {
                grant_type,
                token_url,
                auth_url,
                client_id,
                client_secret,
                scope,
                header_prefix,
                access_token,
            } => {
                let mut entries = vec![
                    json!({ "key": "grant_type", "value": grant_type, "type": "string" }),
                    json!({ "key": "accessTokenUrl", "value": token_url, "type": "string" }),
                    json!({ "key": "clientId", "value": client_id, "type": "string" }),
                ];
                if let Some(v) = auth_url {
                    entries.push(json!({ "key": "authUrl", "value": v, "type": "string" }));
                }
                if let Some(v) = client_secret {
                    entries.push(json!({ "key": "clientSecret", "value": v, "type": "string" }));
                }
                if let Some(v) = scope {
                    entries.push(json!({ "key": "scope", "value": v, "type": "string" }));
                }
                if let Some(v) = header_prefix {
                    entries.push(json!({ "key": "headerPrefix", "value": v, "type": "string" }));
                }
                if let Some(v) = access_token {
                    entries.push(json!({ "key": "accessToken", "value": v, "type": "string" }));
                }
                Some(json!({ "type": "oauth2", "oauth2": entries }))
            }
        }
    }

    fn map_events(pre: &str, test: &str) -> Vec<Value> {
        let mut events = Vec::new();
        if !pre.trim().is_empty() {
            events.push(json!({
                "listen": "prerequest",
                "script": {
                    "type": "text/javascript",
                    "exec": pre.lines().collect::<Vec<_>>()
                }
            }));
        }
        if !test.trim().is_empty() {
            events.push(json!({
                "listen": "test",
                "script": {
                    "type": "text/javascript",
                    "exec": test.lines().collect::<Vec<_>>()
                }
            }));
        }
        events
    }

    fn map_url(raw: &str, params: &[KeyValue]) -> Value {
        let mut url = Map::new();
        url.insert("raw".into(), json!(raw));
        let query: Vec<Value> = params
            .iter()
            .map(|q| {
                let mut item = json!({
                    "key": q.key,
                    "value": q.value,
                    "disabled": !q.enabled
                });
                if let Some(d) = &q.description {
                    item["description"] = json!(d);
                }
                item
            })
            .collect();
        if !query.is_empty() {
            url.insert("query".into(), json!(query));
        }
        if let Some((scheme, rest)) = raw.split_once("://") {
            url.insert("protocol".into(), json!(scheme));
            let without_q = rest.split('?').next().unwrap_or(rest);
            let mut segs = without_q.split('/');
            if let Some(host) = segs.next() {
                if !host.is_empty() {
                    url.insert(
                        "host".into(),
                        json!(host.split('.').collect::<Vec<_>>()),
                    );
                }
            }
            let path: Vec<&str> = segs.filter(|s| !s.is_empty()).collect();
            if !path.is_empty() {
                url.insert("path".into(), json!(path));
            }
        }
        Value::Object(url)
    }

    fn map_body(body: &BodyConfig) -> Option<Value> {
        match body {
            BodyConfig::None => None,
            BodyConfig::Raw { language, content } => Some(json!({
                "mode": "raw",
                "raw": content,
                "options": { "raw": { "language": language } }
            })),
            BodyConfig::UrlEncoded { entries } => Some(json!({
                "mode": "urlencoded",
                "urlencoded": entries.iter().map(|kv| {
                    let mut o = json!({
                        "key": kv.key,
                        "value": kv.value,
                        "type": "text",
                        "disabled": !kv.enabled
                    });
                    if let Some(d) = &kv.description {
                        o["description"] = json!(d);
                    }
                    o
                }).collect::<Vec<_>>()
            })),
            BodyConfig::FormData { entries } => Some(json!({
                "mode": "formdata",
                "formdata": entries.iter().map(|kv| {
                    let mut o = if kv.is_file {
                        json!({
                            "key": kv.key,
                            "type": "file",
                            "src": kv.file_path.as_deref().unwrap_or(""),
                            "disabled": !kv.enabled
                        })
                    } else {
                        json!({
                            "key": kv.key,
                            "value": kv.value,
                            "type": "text",
                            "disabled": !kv.enabled
                        })
                    };
                    if let Some(d) = &kv.description {
                        o["description"] = json!(d);
                    }
                    o
                }).collect::<Vec<_>>()
            })),
            BodyConfig::Binary { file_path } => Some(json!({
                "mode": "file",
                "file": { "src": file_path }
            })),
            BodyConfig::Graphql {
                query, variables, ..
            } => Some(json!({
                "mode": "graphql",
                "graphql": { "query": query, "variables": variables }
            })),
        }
    }

    fn map_req(r: &RequestItem) -> Value {
        let headers: Vec<Value> = r
            .headers
            .iter()
            .map(|h| {
                let mut o = json!({
                    "key": h.key,
                    "value": h.value,
                    "disabled": !h.enabled
                });
                if let Some(d) = &h.description {
                    o["description"] = json!(d);
                }
                o
            })
            .collect();
        let mut req_obj = json!({
            "method": r.method.as_str(),
            "header": headers,
            "url": map_url(&r.url, &r.params)
        });
        if let Some(d) = &r.description {
            req_obj["description"] = json!(d);
        }
        if let Some(a) = map_auth(&r.auth) {
            req_obj["auth"] = a;
        }
        if let Some(b) = map_body(&r.body) {
            req_obj["body"] = b;
        }
        let mut item = json!({
            "name": r.name,
            "request": req_obj
        });
        let events = map_events(&r.pre_request_script, &r.test_script);
        if !events.is_empty() {
            item["event"] = json!(events);
        }
        if !r.examples.is_empty() {
            item["response"] = json!(
                r.examples
                    .iter()
                    .map(|ex| json!({
                        "name": ex.name,
                        "status": ex.status_text,
                        "code": ex.status,
                        "header": ex.headers.iter().map(|h| json!({
                            "key": h.key,
                            "value": h.value
                        })).collect::<Vec<_>>(),
                        "body": ex.body
                    }))
                    .collect::<Vec<_>>()
            );
        }
        item
    }

    fn map_folder(f: &Folder) -> Value {
        let mut items: Vec<Value> = f.folders.iter().map(map_folder).collect();
        items.extend(f.requests.iter().map(map_req));
        let mut obj = json!({
            "name": f.name,
            "item": items
        });
        if let Some(d) = &f.description {
            obj["description"] = json!(d);
        }
        if let Some(a) = map_auth(&f.auth) {
            obj["auth"] = a;
        }
        let events = map_events(&f.pre_request_script, &f.test_script);
        if !events.is_empty() {
            obj["event"] = json!(events);
        }
        obj
    }

    let collection = sanitize_collection_for_sync(collection);
    let mut items: Vec<Value> = collection.folders.iter().map(map_folder).collect();
    items.extend(collection.requests.iter().map(map_req));

    let mut info = json!({
        "_postman_id": collection.id,
        "name": collection.name,
        "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"
    });
    if let Some(d) = &collection.description {
        info["description"] = json!(d);
    }

    let mut payload = json!({
        "info": info,
        "item": items
    });
    if let Some(a) = map_auth(&collection.auth) {
        payload["auth"] = a;
    }
    let col_events = map_events(&collection.pre_request_script, &collection.test_script);
    if !col_events.is_empty() {
        payload["event"] = json!(col_events);
    }
    if !collection.variables.is_empty() {
        payload["variable"] = json!(
            collection
                .variables
                .iter()
                .map(|v| json!({
                    "key": v.key,
                    "value": v.initial_value,
                    "type": if v.secret { "secret" } else { "string" },
                    "disabled": !v.enabled
                }))
                .collect::<Vec<_>>()
        );
    }
    Ok(serde_json::to_string_pretty(&payload)?)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenApiExportResult {
    pub json: String,
    pub skipped: Vec<String>,
}

fn split_server_and_path(raw_url: &str) -> Option<(Option<String>, String)> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return None;
    }
    let without_frag = trimmed.split('#').next().unwrap_or(trimmed);
    let without_query = without_frag.split('?').next().unwrap_or(without_frag);
    if let Some(idx) = without_query.find("://") {
        let after_scheme = &without_query[idx + 3..];
        let (origin_host, path) = match after_scheme.find('/') {
            Some(slash) => (&after_scheme[..slash], &after_scheme[slash..]),
            None => (after_scheme, "/"),
        };
        let scheme = &without_query[..idx];
        let server = format!("{scheme}://{origin_host}");
        Some((Some(server), path.to_string()))
    } else if without_query.starts_with("{{") {
        if let Some(end) = without_query.find("}}") {
            let server = without_query[..end + 2].to_string();
            let rest = &without_query[end + 2..];
            let path = if rest.is_empty() {
                "/".to_string()
            } else if rest.starts_with('/') {
                rest.to_string()
            } else {
                format!("/{rest}")
            };
            Some((Some(server), path))
        } else {
            None
        }
    } else {
        let path = if without_query.starts_with('/') {
            without_query.to_string()
        } else {
            format!("/{without_query}")
        };
        Some((None, path))
    }
}

fn convert_path_vars(path: &str, re: &Regex) -> (String, Vec<String>) {
    let mut vars = Vec::new();
    let converted = re
        .replace_all(path, |caps: &regex::Captures<'_>| {
            let name = caps[1].trim().to_string();
            if !vars.contains(&name) {
                vars.push(name.clone());
            }
            format!("{{{name}}}")
        })
        .into_owned();
    (converted, vars)
}

fn register_security_scheme(
    auth: &AuthConfig,
    schemes: &mut Map<String, Value>,
) -> Option<String> {
    match auth {
        AuthConfig::Inherit | AuthConfig::None => None,
        AuthConfig::Bearer { .. } => {
            schemes
                .entry("bearerAuth")
                .or_insert_with(|| json!({ "type": "http", "scheme": "bearer" }));
            Some("bearerAuth".into())
        }
        AuthConfig::Basic { .. } => {
            schemes
                .entry("basicAuth")
                .or_insert_with(|| json!({ "type": "http", "scheme": "basic" }));
            Some("basicAuth".into())
        }
        AuthConfig::ApiKey { key, location, .. } => {
            let scheme_name = format!(
                "apiKey_{}",
                if key.trim().is_empty() { "header" } else { key.trim() }
            )
            .replace(|c: char| !c.is_ascii_alphanumeric() && c != '_', "_");
            let param_name = if key.trim().is_empty() {
                "X-API-Key"
            } else {
                key.trim()
            };
            schemes.entry(scheme_name.clone()).or_insert_with(|| {
                json!({
                    "type": "apiKey",
                    "name": param_name,
                    "in": if *location == ApiKeyLocation::Query { "query" } else { "header" }
                })
            });
            Some(scheme_name)
        }
        AuthConfig::OAuth2 {
            grant_type,
            token_url,
            auth_url,
            scope,
            ..
        } => {
            let t_url = if token_url.trim().is_empty() {
                "https://auth.example.com/token"
            } else {
                token_url.trim()
            };
            let scopes: Map<String, Value> = scope
                .as_deref()
                .unwrap_or("")
                .split_whitespace()
                .filter(|s| !s.is_empty())
                .map(|s| (s.to_string(), json!(s)))
                .collect();
            let flow = match grant_type.as_str() {
                "password" => json!({ "password": { "tokenUrl": t_url, "scopes": scopes } }),
                "authorization_code" => json!({
                    "authorizationCode": {
                        "authorizationUrl": auth_url.as_deref().unwrap_or("https://auth.example.com/authorize"),
                        "tokenUrl": t_url,
                        "scopes": scopes
                    }
                }),
                _ => json!({ "clientCredentials": { "tokenUrl": t_url, "scopes": scopes } }),
            };
            schemes
                .entry("oauth2")
                .or_insert_with(|| json!({ "type": "oauth2", "flows": flow }));
            Some("oauth2".into())
        }
    }
}

/// Exports a Velloz `Collection` as sanitized OpenAPI 3.0.3 JSON, reporting skipped items.
pub fn export_openapi_30(collection: &Collection) -> Result<OpenApiExportResult> {
    let collection = sanitize_collection_for_sync(collection);
    let var_re = Regex::new(r"\{\{\s*([^{}\s]+)\s*\}\}").unwrap();
    let mut skipped = Vec::new();
    let mut servers = BTreeSet::new();
    let mut tags = BTreeSet::new();
    let mut paths: BTreeMap<String, Map<String, Value>> = BTreeMap::new();
    let mut schemes = Map::new();

    if !collection.pre_request_script.trim().is_empty() {
        skipped.push(format!("Collection pre-request script: {}", collection.name));
    }
    if !collection.test_script.trim().is_empty() {
        skipped.push(format!("Collection test script: {}", collection.name));
    }
    let root_sec = register_security_scheme(&collection.auth, &mut schemes);

    fn walk_requests(
        requests: &[RequestItem],
        tag: Option<&str>,
        inherited_sec: Option<&str>,
        var_re: &Regex,
        servers: &mut BTreeSet<String>,
        paths: &mut BTreeMap<String, Map<String, Value>>,
        schemes: &mut Map<String, Value>,
        skipped: &mut Vec<String>,
    ) {
        for r in requests {
            if matches!(r.protocol.as_str(), "websocket" | "sse") {
                skipped.push(format!("{} request (unsupported in OpenAPI 3.0): {}", r.protocol.to_uppercase(), r.name));
                continue;
            }
            if !r.pre_request_script.trim().is_empty() {
                skipped.push(format!("Pre-request script on request: {}", r.name));
            }
            if !r.test_script.trim().is_empty() {
                skipped.push(format!("Test script on request: {}", r.name));
            }
            let Some((srv, raw_path)) = split_server_and_path(&r.url) else {
                skipped.push(format!("Request with empty/invalid URL: {}", r.name));
                continue;
            };
            if let Some(s) = srv {
                servers.insert(s);
            }
            let (oa_path, path_vars) = convert_path_vars(&raw_path, var_re);
            let method_key = r.method.as_str().to_lowercase();
            let path_entry = paths.entry(oa_path.clone()).or_default();
            if path_entry.contains_key(&method_key) {
                skipped.push(format!(
                    "Duplicate {} {} request: {}",
                    r.method.as_str(),
                    oa_path,
                    r.name
                ));
                continue;
            }

            let mut parameters = Vec::new();
            for pv in path_vars {
                parameters.push(json!({
                    "name": pv,
                    "in": "path",
                    "required": true,
                    "schema": { "type": "string" }
                }));
            }
            for q in &r.params {
                if !q.enabled || q.key.trim().is_empty() {
                    continue;
                }
                let mut p = json!({
                    "name": q.key,
                    "in": "query",
                    "schema": { "type": "string" }
                });
                if !q.value.is_empty() {
                    p["example"] = json!(q.value);
                }
                if let Some(d) = &q.description {
                    p["description"] = json!(d);
                }
                parameters.push(p);
            }
            for h in &r.headers {
                if !h.enabled || h.key.trim().is_empty() {
                    continue;
                }
                let mut p = json!({
                    "name": h.key,
                    "in": "header",
                    "schema": { "type": "string" }
                });
                if !h.value.is_empty() {
                    p["example"] = json!(h.value);
                }
                if let Some(d) = &h.description {
                    p["description"] = json!(d);
                }
                parameters.push(p);
            }

            let mut responses = Map::new();
            for ex in &r.examples {
                responses.insert(
                    ex.status.to_string(),
                    json!({
                        "description": if ex.status_text.trim().is_empty() { &ex.name } else { &ex.status_text }
                    }),
                );
            }
            if responses.is_empty() {
                responses.insert("200".into(), json!({ "description": "OK" }));
            }

            let mut op = json!({
                "summary": r.name,
                "responses": responses
            });
            if let Some(d) = &r.description {
                op["description"] = json!(d);
            }
            if let Some(t) = tag {
                op["tags"] = json!([t]);
            }
            if !parameters.is_empty() {
                op["parameters"] = json!(parameters);
            }

            let op_sec = match &r.auth {
                AuthConfig::Inherit => inherited_sec.map(String::from),
                AuthConfig::None => Some(String::new()),
                other => register_security_scheme(other, schemes),
            };
            if let Some(sec_name) = op_sec {
                if sec_name.is_empty() {
                    op["security"] = json!([]);
                } else {
                    op["security"] = json!([{ sec_name: [] }]);
                }
            }

            if matches!(r.method, HttpMethod::Post | HttpMethod::Put | HttpMethod::Patch | HttpMethod::Delete) {
                let req_body = match &r.body {
                    BodyConfig::None => None,
                    BodyConfig::Raw { language, content } => {
                        let mime = match language.to_ascii_lowercase().as_str() {
                            "json" => "application/json",
                            "xml" => "application/xml",
                            "html" => "text/html",
                            "javascript" => "application/javascript",
                            _ => "text/plain",
                        };
                        let mut media = json!({ "schema": { "type": "string" } });
                        if !content.is_empty() {
                            if mime == "application/json" {
                                if let Ok(v) = serde_json::from_str::<Value>(content) {
                                    media = json!({ "schema": { "type": "object" }, "example": v });
                                } else {
                                    media["example"] = json!(content);
                                }
                            } else {
                                media["example"] = json!(content);
                            }
                        }
                        Some(json!({ "content": { mime: media } }))
                    }
                    BodyConfig::UrlEncoded { entries } => {
                        let mut props = Map::new();
                        for kv in entries.iter().filter(|e| e.enabled && !e.key.trim().is_empty()) {
                            props.insert(kv.key.clone(), json!({ "type": "string" }));
                        }
                        Some(json!({
                            "content": {
                                "application/x-www-form-urlencoded": {
                                    "schema": { "type": "object", "properties": props }
                                }
                            }
                        }))
                    }
                    BodyConfig::FormData { entries } => {
                        let mut props = Map::new();
                        for kv in entries.iter().filter(|e| e.enabled && !e.key.trim().is_empty()) {
                            let prop = if kv.is_file {
                                json!({ "type": "string", "format": "binary" })
                            } else {
                                json!({ "type": "string" })
                            };
                            props.insert(kv.key.clone(), prop);
                        }
                        Some(json!({
                            "content": {
                                "multipart/form-data": {
                                    "schema": { "type": "object", "properties": props }
                                }
                            }
                        }))
                    }
                    BodyConfig::Binary { .. } => Some(json!({
                        "content": {
                            "application/octet-stream": {
                                "schema": { "type": "string", "format": "binary" }
                            }
                        }
                    })),
                    BodyConfig::Graphql { query, .. } => Some(json!({
                        "content": {
                            "application/json": {
                                "schema": {
                                    "type": "object",
                                    "properties": {
                                        "query": { "type": "string", "example": query },
                                        "variables": { "type": "object" }
                                    }
                                }
                            }
                        }
                    })),
                };
                if let Some(rb) = req_body {
                    op["requestBody"] = rb;
                }
            }

            path_entry.insert(method_key, op);
        }
    }

    fn walk_folders(
        folders: &[Folder],
        inherited_sec: Option<&str>,
        var_re: &Regex,
        servers: &mut BTreeSet<String>,
        tags: &mut BTreeSet<String>,
        paths: &mut BTreeMap<String, Map<String, Value>>,
        schemes: &mut Map<String, Value>,
        skipped: &mut Vec<String>,
    ) {
        for f in folders {
            tags.insert(f.name.clone());
            if !f.pre_request_script.trim().is_empty() {
                skipped.push(format!("Folder pre-request script: {}", f.name));
            }
            if !f.test_script.trim().is_empty() {
                skipped.push(format!("Folder test script: {}", f.name));
            }
            let f_sec = match &f.auth {
                AuthConfig::Inherit => inherited_sec.map(String::from),
                AuthConfig::None => None,
                other => register_security_scheme(other, schemes),
            };
            walk_requests(
                &f.requests,
                Some(&f.name),
                f_sec.as_deref(),
                var_re,
                servers,
                paths,
                schemes,
                skipped,
            );
            walk_folders(
                &f.folders,
                f_sec.as_deref(),
                var_re,
                servers,
                tags,
                paths,
                schemes,
                skipped,
            );
        }
    }

    walk_requests(
        &collection.requests,
        None,
        root_sec.as_deref(),
        &var_re,
        &mut servers,
        &mut paths,
        &mut schemes,
        &mut skipped,
    );
    walk_folders(
        &collection.folders,
        root_sec.as_deref(),
        &var_re,
        &mut servers,
        &mut tags,
        &mut paths,
        &mut schemes,
        &mut skipped,
    );

    let mut doc = json!({
        "openapi": "3.0.3",
        "info": {
            "title": if collection.name.trim().is_empty() { "Velloz Collection" } else { collection.name.trim() },
            "version": "1.0.0"
        },
        "paths": paths
    });
    if let Some(d) = &collection.description {
        doc["info"]["description"] = json!(d);
    }
    if !servers.is_empty() {
        doc["servers"] = json!(servers.into_iter().map(|u| json!({ "url": u })).collect::<Vec<_>>());
    }
    if !tags.is_empty() {
        doc["tags"] = json!(tags.into_iter().map(|t| json!({ "name": t })).collect::<Vec<_>>());
    }
    if !schemes.is_empty() {
        doc["components"] = json!({ "securitySchemes": schemes });
    }
    if let Some(sec) = root_sec {
        doc["security"] = json!([{ sec: [] }]);
    }

    Ok(OpenApiExportResult {
        json: serde_json::to_string_pretty(&doc)?,
        skipped,
    })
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

    #[test]
    fn postman_v21_round_trip_and_zero_secrets() {
        let mut col = Collection::new("ws-1", "Full Suite");
        col.auth = AuthConfig::Bearer {
            token: "COL_SECRET_BEARER".into(),
        };
        let mut v_secret = EnvVariable::new("API_SECRET", "RAW_VAR_SECRET");
        v_secret.secret = true;
        let v_ref = EnvVariable::new("BASE_URL", "https://api.example.com");
        col.variables = vec![v_secret, v_ref];
        col.pre_request_script = "console.log('col-pre');".into();
        col.test_script = "pm.test('ok', () => {});".into();

        let mut req_post = RequestItem::new(
            "Create User",
            HttpMethod::Post,
            "https://api.example.com/users?role=admin",
        );
        req_post.params = vec![KeyValue {
            id: "p1".into(),
            key: "role".into(),
            value: "admin".into(),
            initial_value: String::new(),
            description: Some("User role".into()),
            enabled: true,
            is_file: false,
            file_path: None,
        }];
        req_post.headers = vec![
            KeyValue {
                id: "h1".into(),
                key: "X-Custom".into(),
                value: "{{custom_val}}".into(),
                initial_value: String::new(),
                description: None,
                enabled: true,
                is_file: false,
                file_path: None,
            },
            KeyValue {
                id: "h2".into(),
                key: "Authorization".into(),
                value: "Bearer HEADER_SECRET".into(),
                initial_value: String::new(),
                description: None,
                enabled: true,
                is_file: false,
                file_path: None,
            },
        ];
        req_post.auth = AuthConfig::OAuth2 {
            grant_type: "client_credentials".into(),
            token_url: "https://auth.example.com/token".into(),
            auth_url: None,
            client_id: "CID_SECRET".into(),
            client_secret: Some("CSECRET_SECRET".into()),
            scope: Some("read".into()),
            header_prefix: Some("Bearer".into()),
            access_token: Some("ATOK_SECRET".into()),
        };
        req_post.body = BodyConfig::Raw {
            language: "json".into(),
            content: r#"{"name":"Alice"}"#.into(),
        };
        req_post.pre_request_script = "console.log('req-pre');".into();
        req_post.test_script = "console.log('req-test');".into();

        let mut req_form = RequestItem::new("Upload", HttpMethod::Post, "https://api.example.com/upload");
        req_form.body = BodyConfig::FormData {
            entries: vec![KeyValue {
                id: "f1".into(),
                key: "file".into(),
                value: String::new(),
                initial_value: String::new(),
                description: None,
                enabled: true,
                is_file: true,
                file_path: Some("/tmp/a.txt".into()),
            }],
        };

        let mut req_bin = RequestItem::new("Binary", HttpMethod::Put, "https://api.example.com/bin");
        req_bin.body = BodyConfig::Binary {
            file_path: "/tmp/raw.bin".into(),
        };

        let mut req_gql = RequestItem::new("GQL", HttpMethod::Post, "https://api.example.com/graphql");
        req_gql.body = BodyConfig::Graphql {
            query: "{ me { id } }".into(),
            variables: "{}".into(),
            operation_name: None,
        };

        let folder = Folder {
            id: "f1".into(),
            name: "Users".into(),
            description: None,
            auth: AuthConfig::ApiKey {
                key: "X-API-Key".into(),
                value: "FOLDER_SECRET".into(),
                location: ApiKeyLocation::Header,
            },
            pre_request_script: String::new(),
            test_script: String::new(),
            folders: vec![],
            requests: vec![req_post, req_form, req_bin, req_gql],
            revision: 1,
        };
        col.folders.push(folder);

        let exported = export_postman_v21(&col).unwrap();
        for secret in [
            "COL_SECRET_BEARER",
            "RAW_VAR_SECRET",
            "HEADER_SECRET",
            "CID_SECRET",
            "CSECRET_SECRET",
            "ATOK_SECRET",
            "FOLDER_SECRET",
        ] {
            assert!(!exported.contains(secret), "secret leaked in postman export: {secret}");
        }
        assert!(exported.contains("{{custom_val}}"));

        let reimported = import_postman_collection("ws-1", &exported).unwrap();
        assert_eq!(reimported.folders.len(), 1);
        assert_eq!(reimported.folders[0].name, "Users");
        assert!(matches!(reimported.auth, AuthConfig::Bearer { .. }));
        assert!(matches!(reimported.folders[0].auth, AuthConfig::ApiKey { .. }));
        assert_eq!(reimported.variables.len(), 2);
        assert_eq!(reimported.pre_request_script, "console.log('col-pre');");
        assert_eq!(reimported.test_script, "vz.test('ok', () => {});");

        let r0 = &reimported.folders[0].requests[0];
        assert_eq!(r0.params.len(), 1);
        assert_eq!(r0.params[0].key, "role");
        assert_eq!(r0.headers.len(), 2);
        assert!(matches!(r0.auth, AuthConfig::OAuth2 { .. }));
        assert!(matches!(&r0.body, BodyConfig::Raw { content, .. } if content.contains("Alice")));
        assert!(matches!(reimported.folders[0].requests[1].body, BodyConfig::FormData { .. }));
        assert!(matches!(reimported.folders[0].requests[2].body, BodyConfig::Binary { .. }));
        assert!(matches!(reimported.folders[0].requests[3].body, BodyConfig::Graphql { .. }));

        // Postman environment export strips secrets and current_value
        let mut env_secret = EnvVariable::new("TOKEN", "ENV_INIT_SECRET");
        env_secret.secret = true;
        env_secret.current_value = "ENV_CUR_SECRET".into();
        let mut env_ref = EnvVariable::new("REF", "{{shared}}");
        env_ref.secret = true;
        env_ref.current_value = "LOCAL_ONLY".into();
        let env = Environment {
            id: "env-1".into(),
            workspace_id: "ws-1".into(),
            name: "Prod".into(),
            variables: vec![env_secret, env_ref],
            revision: 1,
        };
        let env_json = export_postman_environment(&env).unwrap();
        assert!(!env_json.contains("ENV_INIT_SECRET"));
        assert!(!env_json.contains("ENV_CUR_SECRET"));
        assert!(!env_json.contains("LOCAL_ONLY"));
        assert!(env_json.contains("{{shared}}"));
    }

    #[test]
    fn openapi_30_export_reimports_reports_skipped_and_strips_secrets() {
        let mut col = Collection::new("ws-1", "Orders API");
        col.auth = AuthConfig::Bearer {
            token: "OA_BEARER_SECRET".into(),
        };
        col.pre_request_script = "console.log('skip-me');".into();

        let mut get_order = RequestItem::new(
            "Get Order",
            HttpMethod::Get,
            "https://api.orders.dev/orders/{{order_id}}",
        );
        get_order.params = vec![KeyValue {
            id: "q1".into(),
            key: "expand".into(),
            value: "items".into(),
            initial_value: String::new(),
            description: None,
            enabled: true,
            is_file: false,
            file_path: None,
        }];
        get_order.headers = vec![KeyValue {
            id: "h1".into(),
            key: "X-Trace".into(),
            value: "{{trace_id}}".into(),
            initial_value: String::new(),
            description: None,
            enabled: true,
            is_file: false,
            file_path: None,
        }];

        let mut dup_order = get_order.clone();
        dup_order.id = "dup-1".into();
        dup_order.name = "Get Order Dup".into();

        let mut ws_req = RequestItem::new("Live WS", HttpMethod::Get, "wss://api.orders.dev/ws");
        ws_req.protocol = "websocket".into();

        let mut sse_req = RequestItem::new("Live SSE", HttpMethod::Get, "https://api.orders.dev/events");
        sse_req.protocol = "sse".into();

        col.folders.push(Folder {
            id: "fld-orders".into(),
            name: "Orders".into(),
            description: None,
            auth: AuthConfig::Inherit,
            pre_request_script: String::new(),
            test_script: String::new(),
            folders: vec![],
            requests: vec![get_order, dup_order, ws_req, sse_req],
            revision: 1,
        });

        let result = export_openapi_30(&col).unwrap();
        assert!(!result.json.contains("OA_BEARER_SECRET"));
        assert!(result.json.contains("/orders/{order_id}"));
        assert!(result.json.contains("{{trace_id}}"));
        assert!(result.json.contains("\"bearerAuth\""));
        assert!(result.json.contains("\"Orders\""));
        assert!(result.json.contains("\"https://api.orders.dev\""));

        assert!(result.skipped.iter().any(|s| s.contains("pre-request script")));
        assert!(result.skipped.iter().any(|s| s.contains("Duplicate GET /orders/{order_id}")));
        assert!(result.skipped.iter().any(|s| s.contains("WEBSOCKET")));
        assert!(result.skipped.iter().any(|s| s.contains("SSE")));

        let reimported = import_openapi("ws-1", &result.json).unwrap();
        assert_eq!(reimported.name, "Orders API");
        assert_eq!(reimported.requests.len(), 1);
    }
}
