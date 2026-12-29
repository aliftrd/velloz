use crate::models::{
    AuthConfig, BodyConfig, Collection, EnvVariable, Environment, Folder, KeyValue, RequestItem,
    SavedExample,
};
use serde_json::Value;
use std::collections::HashMap;

pub fn is_sensitive_key(key: &str) -> bool {
    let lower = key.trim().to_ascii_lowercase();
    if matches!(lower.as_str(), "key" | "auth" | "sig" | "pass") {
        return true;
    }
    [
        "authorization",
        "cookie",
        "secret",
        "token",
        "password",
        "passwd",
        "pwd",
        "api_key",
        "api-key",
        "apikey",
        "private_key",
        "private-key",
        "signature",
        "csrf",
        "xsrf",
        "credential",
        "session",
        "bearer",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn is_only_var_refs(value: &str) -> bool {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return true;
    }
    let lower = trimmed.to_ascii_lowercase();
    let rest = ["bearer ", "basic ", "token ", "apikey ", "digest "]
        .iter()
        .find_map(|p| lower.starts_with(p).then(|| &trimmed[p.len()..]))
        .unwrap_or(trimmed);

    let mut out = String::with_capacity(rest.len());
    let mut chars = rest.chars().peekable();
    let mut saw_ref = false;
    while let Some(ch) = chars.next() {
        if ch == '{' && chars.peek() == Some(&'{') {
            chars.next();
            let mut closed = false;
            while let Some(inner) = chars.next() {
                if inner == '}' && chars.peek() == Some(&'}') {
                    chars.next();
                    closed = true;
                    saw_ref = true;
                    break;
                }
            }
            if !closed {
                return false;
            }
        } else {
            out.push(ch);
        }
    }
    saw_ref && out.chars().all(|c| c.is_whitespace() || c == ':')
}

pub fn sanitize_secret_value(value: &str) -> String {
    if is_only_var_refs(value) {
        value.to_string()
    } else {
        String::new()
    }
}

fn sanitize_kv_list(items: &mut [KeyValue]) {
    for kv in items {
        if is_sensitive_key(&kv.key) {
            kv.value = sanitize_secret_value(&kv.value);
            kv.initial_value = sanitize_secret_value(&kv.initial_value);
        }
    }
}

pub fn sanitize_auth(auth: &mut AuthConfig) {
    match auth {
        AuthConfig::Inherit | AuthConfig::None => {}
        AuthConfig::Bearer { token } => *token = sanitize_secret_value(token),
        AuthConfig::Basic { username, password } => {
            *username = sanitize_secret_value(username);
            *password = sanitize_secret_value(password);
        }
        AuthConfig::ApiKey { value, .. } => *value = sanitize_secret_value(value),
        AuthConfig::OAuth2 {
            client_id,
            client_secret,
            access_token,
            ..
        } => {
            *client_id = sanitize_secret_value(client_id);
            if let Some(s) = client_secret {
                *s = sanitize_secret_value(s);
            }
            if let Some(t) = access_token {
                *t = sanitize_secret_value(t);
            }
        }
    }
}

fn sanitize_url_query(url: &str) -> String {
    let Some((base, rest)) = url.split_once('?') else {
        return url.to_string();
    };
    let (query, fragment) = match rest.split_once('#') {
        Some((q, f)) => (q, Some(f)),
        None => (rest, None),
    };
    let rebuilt: Vec<String> = query
        .split('&')
        .map(|pair| {
            let Some((k, v)) = pair.split_once('=') else {
                return pair.to_string();
            };
            if is_sensitive_key(k) {
                format!("{k}={}", sanitize_secret_value(v))
            } else {
                pair.to_string()
            }
        })
        .collect();
    match fragment {
        Some(f) => format!("{base}?{}#{f}", rebuilt.join("&")),
        None => format!("{base}?{}", rebuilt.join("&")),
    }
}

fn sanitize_json_secrets(val: &mut Value) {
    match val {
        Value::Object(map) => {
            for (k, v) in map.iter_mut() {
                if is_sensitive_key(k) {
                    if let Value::String(s) = v {
                        *s = sanitize_secret_value(s);
                    }
                } else {
                    sanitize_json_secrets(v);
                }
            }
        }
        Value::Array(arr) => {
            for item in arr {
                sanitize_json_secrets(item);
            }
        }
        _ => {}
    }
}

pub fn sanitize_example_for_sync(ex: &mut SavedExample) {
    sanitize_kv_list(&mut ex.headers);
    if let Ok(mut parsed) = serde_json::from_str::<Value>(&ex.body) {
        sanitize_json_secrets(&mut parsed);
        if let Ok(s) = serde_json::to_string(&parsed) {
            ex.body = s;
        }
    }
}

pub fn sanitize_request_for_sync(req: &RequestItem) -> RequestItem {
    let mut s = req.clone();
    s.url = sanitize_url_query(&s.url);
    sanitize_kv_list(&mut s.params);
    sanitize_kv_list(&mut s.headers);
    sanitize_auth(&mut s.auth);
    match &mut s.body {
        BodyConfig::UrlEncoded { entries } | BodyConfig::FormData { entries } => {
            sanitize_kv_list(entries);
        }
        _ => {}
    }
    for ex in &mut s.examples {
        sanitize_example_for_sync(ex);
    }
    s
}

pub fn sanitize_folder_for_sync(folder: &Folder) -> Folder {
    let mut s = folder.clone();
    sanitize_auth(&mut s.auth);
    s.folders = s.folders.iter().map(sanitize_folder_for_sync).collect();
    s.requests = s.requests.iter().map(sanitize_request_for_sync).collect();
    s
}

fn sanitize_vars(vars: &mut [EnvVariable]) {
    for var in vars {
        var.current_value.clear();
        if var.secret {
            var.initial_value = sanitize_secret_value(&var.initial_value);
        }
    }
}

pub fn sanitize_environment_for_sync(env: &Environment) -> Environment {
    let mut sanitized = env.clone();
    sanitize_vars(&mut sanitized.variables);
    sanitized
}

pub fn sanitize_collection_for_sync(col: &Collection) -> Collection {
    let mut sanitized = col.clone();
    sanitize_auth(&mut sanitized.auth);
    sanitize_vars(&mut sanitized.variables);
    sanitized.folders = sanitized
        .folders
        .iter()
        .map(sanitize_folder_for_sync)
        .collect();
    sanitized.requests = sanitized
        .requests
        .iter()
        .map(sanitize_request_for_sync)
        .collect();
    sanitized
}

fn merge_vars_preserve_local(local: &[EnvVariable], incoming: &[EnvVariable]) -> Vec<EnvVariable> {
    let by_id: HashMap<&str, &EnvVariable> = local.iter().map(|v| (v.id.as_str(), v)).collect();
    incoming
        .iter()
        .map(|inc| {
            let mut merged = inc.clone();
            if let Some(loc) = by_id.get(inc.id.as_str()) {
                merged.current_value = loc.current_value.clone();
                if loc.secret {
                    merged.secret = true;
                    if merged.initial_value.is_empty() {
                        merged.initial_value = loc.initial_value.clone();
                    }
                }
            }
            merged
        })
        .collect()
}

fn merge_auth_preserve_local(local: &AuthConfig, incoming: &AuthConfig) -> AuthConfig {
    let keep = |loc: &str, inc: &str| {
        if inc.is_empty() && !loc.is_empty() {
            loc.to_string()
        } else {
            inc.to_string()
        }
    };
    let keep_opt = |loc: &Option<String>, inc: &Option<String>| match (loc, inc) {
        (Some(l), Some(i)) if i.is_empty() && !l.is_empty() => Some(l.clone()),
        (Some(l), None) if !l.is_empty() => Some(l.clone()),
        _ => inc.clone(),
    };
    match (local, incoming) {
        (AuthConfig::Bearer { token: lt }, AuthConfig::Bearer { token: it }) => {
            AuthConfig::Bearer { token: keep(lt, it) }
        }
        (
            AuthConfig::Basic {
                username: lu,
                password: lp,
            },
            AuthConfig::Basic {
                username: iu,
                password: ip,
            },
        ) => AuthConfig::Basic {
            username: keep(lu, iu),
            password: keep(lp, ip),
        },
        (
            AuthConfig::ApiKey { value: lv, .. },
            AuthConfig::ApiKey {
                key,
                value: iv,
                location,
            },
        ) => AuthConfig::ApiKey {
            key: key.clone(),
            value: keep(lv, iv),
            location: location.clone(),
        },
        (
            AuthConfig::OAuth2 {
                client_id: lcid,
                client_secret: lcs,
                access_token: lat,
                ..
            },
            AuthConfig::OAuth2 {
                grant_type,
                token_url,
                auth_url,
                client_id: icid,
                client_secret: ics,
                scope,
                header_prefix,
                access_token: iat,
            },
        ) => AuthConfig::OAuth2 {
            grant_type: grant_type.clone(),
            token_url: token_url.clone(),
            auth_url: auth_url.clone(),
            client_id: keep(lcid, icid),
            client_secret: keep_opt(lcs, ics),
            scope: scope.clone(),
            header_prefix: header_prefix.clone(),
            access_token: keep_opt(lat, iat),
        },
        _ => incoming.clone(),
    }
}

fn merge_kv_preserve_local(local: &[KeyValue], incoming: &[KeyValue]) -> Vec<KeyValue> {
    let by_id: HashMap<&str, &KeyValue> = local.iter().map(|kv| (kv.id.as_str(), kv)).collect();
    incoming
        .iter()
        .map(|inc| {
            let mut merged = inc.clone();
            if is_sensitive_key(&inc.key) {
                if let Some(loc) = by_id.get(inc.id.as_str()) {
                    if merged.value.is_empty() && !loc.value.is_empty() {
                        merged.value = loc.value.clone();
                    }
                    if merged.initial_value.is_empty() && !loc.initial_value.is_empty() {
                        merged.initial_value = loc.initial_value.clone();
                    }
                }
            }
            merged
        })
        .collect()
}

fn merge_url_query_preserve_local(local_url: &str, incoming_url: &str) -> String {
    let Some((_, local_rest)) = local_url.split_once('?') else {
        return incoming_url.to_string();
    };
    let local_query = local_rest.split_once('#').map_or(local_rest, |(q, _)| q);
    let mut local_sensitive: HashMap<&str, &str> = HashMap::new();
    for pair in local_query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if is_sensitive_key(k) && !v.is_empty() {
                local_sensitive.insert(k, v);
            }
        }
    }
    if local_sensitive.is_empty() {
        return incoming_url.to_string();
    }
    let Some((base, inc_rest)) = incoming_url.split_once('?') else {
        return incoming_url.to_string();
    };
    let (inc_query, fragment) = match inc_rest.split_once('#') {
        Some((q, f)) => (q, Some(f)),
        None => (inc_rest, None),
    };
    let rebuilt: Vec<String> = inc_query
        .split('&')
        .map(|pair| {
            let Some((k, v)) = pair.split_once('=') else {
                return pair.to_string();
            };
            if is_sensitive_key(k) && v.is_empty() {
                if let Some(lv) = local_sensitive.get(k) {
                    return format!("{k}={lv}");
                }
            }
            pair.to_string()
        })
        .collect();
    match fragment {
        Some(f) => format!("{base}?{}#{f}", rebuilt.join("&")),
        None => format!("{base}?{}", rebuilt.join("&")),
    }
}

pub fn merge_request_preserve_local(local: &RequestItem, incoming: &RequestItem) -> RequestItem {
    let mut merged = incoming.clone();
    merged.url = merge_url_query_preserve_local(&local.url, &incoming.url);
    merged.params = merge_kv_preserve_local(&local.params, &incoming.params);
    merged.headers = merge_kv_preserve_local(&local.headers, &incoming.headers);
    merged.auth = merge_auth_preserve_local(&local.auth, &incoming.auth);
    merged.body = match (&local.body, &incoming.body) {
        (BodyConfig::UrlEncoded { entries: le }, BodyConfig::UrlEncoded { entries: ie }) => {
            BodyConfig::UrlEncoded {
                entries: merge_kv_preserve_local(le, ie),
            }
        }
        (BodyConfig::FormData { entries: le }, BodyConfig::FormData { entries: ie }) => {
            BodyConfig::FormData {
                entries: merge_kv_preserve_local(le, ie),
            }
        }
        _ => incoming.body.clone(),
    };
    if incoming.examples.is_empty() && !local.examples.is_empty() {
        merged.examples = local.examples.clone();
    } else {
        let ex_by_id: HashMap<&str, &SavedExample> =
            local.examples.iter().map(|e| (e.id.as_str(), e)).collect();
        merged.examples = incoming
            .examples
            .iter()
            .map(|inc_ex| {
                let mut ex = inc_ex.clone();
                if let Some(loc_ex) = ex_by_id.get(inc_ex.id.as_str()) {
                    ex.headers = merge_kv_preserve_local(&loc_ex.headers, &inc_ex.headers);
                }
                ex
            })
            .collect();
    }
    merged
}

fn collect_local_items<'a>(
    folders: &'a [Folder],
    requests: &'a [RequestItem],
    fld_map: &mut HashMap<&'a str, &'a Folder>,
    req_map: &mut HashMap<&'a str, &'a RequestItem>,
) {
    for r in requests {
        req_map.insert(r.id.as_str(), r);
    }
    for f in folders {
        fld_map.insert(f.id.as_str(), f);
        collect_local_items(&f.folders, &f.requests, fld_map, req_map);
    }
}

fn merge_folder_with_maps(
    incoming: &Folder,
    fld_map: &HashMap<&str, &Folder>,
    req_map: &HashMap<&str, &RequestItem>,
) -> Folder {
    let mut merged = incoming.clone();
    if let Some(local) = fld_map.get(incoming.id.as_str()) {
        merged.auth = merge_auth_preserve_local(&local.auth, &incoming.auth);
    }
    merged.folders = incoming
        .folders
        .iter()
        .map(|inc_f| merge_folder_with_maps(inc_f, fld_map, req_map))
        .collect();
    merged.requests = incoming
        .requests
        .iter()
        .map(|inc_r| match req_map.get(inc_r.id.as_str()) {
            Some(loc_r) => merge_request_preserve_local(loc_r, inc_r),
            None => inc_r.clone(),
        })
        .collect();
    merged
}

pub fn merge_folder_preserve_local(local: &Folder, incoming: &Folder) -> Folder {
    let mut fld_map = HashMap::new();
    let mut req_map = HashMap::new();
    fld_map.insert(local.id.as_str(), local);
    collect_local_items(&local.folders, &local.requests, &mut fld_map, &mut req_map);
    merge_folder_with_maps(incoming, &fld_map, &req_map)
}

pub fn merge_environment_preserve_local(local: &Environment, incoming: &Environment) -> Environment {
    let mut merged = incoming.clone();
    merged.variables = merge_vars_preserve_local(&local.variables, &incoming.variables);
    merged
}

pub fn merge_collection_preserve_local(local: &Collection, incoming: &Collection) -> Collection {
    let mut merged = incoming.clone();
    merged.auth = merge_auth_preserve_local(&local.auth, &incoming.auth);
    merged.variables = merge_vars_preserve_local(&local.variables, &incoming.variables);
    let mut fld_map = HashMap::new();
    let mut req_map = HashMap::new();
    collect_local_items(&local.folders, &local.requests, &mut fld_map, &mut req_map);
    merged.folders = incoming
        .folders
        .iter()
        .map(|inc_f| merge_folder_with_maps(inc_f, &fld_map, &req_map))
        .collect();
    merged.requests = incoming
        .requests
        .iter()
        .map(|inc_r| match req_map.get(inc_r.id.as_str()) {
            Some(loc_r) => merge_request_preserve_local(loc_r, inc_r),
            None => inc_r.clone(),
        })
        .collect();
    merged
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{
        ApiKeyLocation, AuthConfig, BodyConfig, EnvVariable, Folder, HttpMethod, KeyValue,
        RequestItem, SavedExample,
    };

    fn kv(id: &str, key: &str, value: &str, initial_value: &str) -> KeyValue {
        KeyValue {
            id: id.into(),
            key: key.into(),
            value: value.into(),
            initial_value: initial_value.into(),
            description: None,
            enabled: true,
            is_file: false,
            file_path: None,
        }
    }

    #[test]
    fn strips_current_and_secret_values_on_sync() {
        let mut secret = EnvVariable::new("API_KEY", "super-secret");
        secret.secret = true;
        let mut secret_ref = EnvVariable::new("TOKEN_REF", "{{vault_token}}");
        secret_ref.secret = true;
        secret_ref.current_value = "real-runtime-val".into();
        let mut normal = EnvVariable::new("BASE_URL", "https://api.velloz.dev");
        normal.current_value = "http://localhost:8080".into();

        let env = Environment {
            id: "e1".into(),
            workspace_id: "w1".into(),
            name: "Dev".into(),
            variables: vec![secret, secret_ref, normal],
            revision: 1,
        };

        let out = sanitize_environment_for_sync(&env);
        assert!(out.variables[0].initial_value.is_empty());
        assert!(out.variables[0].current_value.is_empty());
        assert_eq!(out.variables[1].initial_value, "{{vault_token}}");
        assert!(out.variables[1].current_value.is_empty());
        assert_eq!(out.variables[2].initial_value, "https://api.velloz.dev");
        assert!(out.variables[2].current_value.is_empty());
    }

    #[test]
    fn sanitizes_collection_recursively_while_keeping_var_refs() {
        let mut req = RequestItem::new(
            "Login",
            HttpMethod::Post,
            "https://api.test/login?api_key=url-secret&token={{q_tok}}&page=2",
        );
        req.params = vec![
            kv("p1", "api_key", "param-val-secret", "param-init-secret"),
            kv("p2", "token", "{{param_tok}}", "{{param_tok_init}}"),
            kv("p3", "page", "2", "1"),
        ];
        req.headers = vec![
            kv("h1", "Authorization", "Bearer real-jwt-token", "Bearer init-jwt"),
            kv("h2", "X-Api-Key", "{{api_key}}", "{{api_key}}"),
            kv("h3", "Cookie", "sid=abc123", "sid=init"),
            kv("h4", "Accept", "application/json", "application/json"),
        ];
        req.auth = AuthConfig::OAuth2 {
            grant_type: "client_credentials".into(),
            token_url: "https://auth.test/token".into(),
            auth_url: None,
            client_id: "real-client-id".into(),
            client_secret: Some("real-client-secret".into()),
            scope: Some("read".into()),
            header_prefix: Some("Bearer".into()),
            access_token: Some("real-access-token".into()),
        };
        req.body = BodyConfig::FormData {
            entries: vec![
                kv("f1", "password", "hunter2", "hunter2-init"),
                kv("f2", "client_secret", "{{secret_ref}}", "{{secret_ref}}"),
                kv("f3", "username", "alice", "alice"),
            ],
        };
        req.examples = vec![SavedExample {
            id: "ex1".into(),
            name: "OK".into(),
            status: 200,
            status_text: "OK".into(),
            headers: vec![
                kv("eh1", "Set-Cookie", "session=xyz", "session=init"),
                kv("eh2", "Content-Type", "application/json", ""),
            ],
            body: r#"{"access_token":"eyJsecret","user":{"id":1,"name":"Alice","api_key":"{{kept}}"}}"#.into(),
        }];

        let mut col_secret = EnvVariable::new("COL_SECRET", "col-secret-val");
        col_secret.secret = true;

        let mut folder = Folder {
            id: "fld1".into(),
            name: "Auth".into(),
            description: None,
            auth: AuthConfig::Basic {
                username: "admin".into(),
                password: "pw".into(),
            },
            pre_request_script: String::new(),
            test_script: String::new(),
            folders: vec![],
            requests: vec![req.clone()],
            revision: 1,
        };
        folder.requests[0].auth = AuthConfig::ApiKey {
            key: "X-API-Key".into(),
            value: "raw-key".into(),
            location: ApiKeyLocation::Header,
        };

        let col = Collection {
            id: "c1".into(),
            workspace_id: "w1".into(),
            name: "API".into(),
            description: None,
            auth: AuthConfig::Bearer {
                token: "col-bearer-secret".into(),
            },
            variables: vec![col_secret],
            pre_request_script: String::new(),
            test_script: String::new(),
            folders: vec![folder],
            requests: vec![req],
            revision: 1,
        };

        let out = sanitize_collection_for_sync(&col);
        let serialized = serde_json::to_string(&out).unwrap();
        for leaked in [
            "col-bearer-secret",
            "col-secret-val",
            "url-secret",
            "param-val-secret",
            "param-init-secret",
            "real-jwt-token",
            "init-jwt",
            "sid=abc123",
            "sid=init",
            "real-client-id",
            "real-client-secret",
            "real-access-token",
            "hunter2",
            "hunter2-init",
            "session=xyz",
            "session=init",
            "eyJsecret",
            "raw-key",
        ] {
            assert!(!serialized.contains(leaked), "secret leaked: {leaked}");
        }
        assert!(matches!(&out.folders[0].auth, AuthConfig::Basic { username, password } if username.is_empty() && password.is_empty()));
        assert_eq!(out.requests[0].params[1].value, "{{param_tok}}");
        assert_eq!(out.requests[0].params[1].initial_value, "{{param_tok_init}}");
        assert_eq!(out.requests[0].headers[1].value, "{{api_key}}");
        assert_eq!(out.requests[0].headers[3].value, "application/json");
        assert!(serialized.contains("{{q_tok}}"));
        assert!(serialized.contains("{{secret_ref}}"));
        assert!(serialized.contains("{{kept}}"));
        assert!(out.requests[0].url.contains("page=2"));
    }

    #[test]
    fn merges_incoming_data_by_id_without_overwriting_local_values() {
        let mut local_secret = EnvVariable::new("API_KEY", "local-init-secret");
        local_secret.id = "v1".into();
        local_secret.current_value = "local-runtime-secret".into();
        local_secret.secret = true;

        let mut incoming_secret = EnvVariable::new("API_KEY", "");
        incoming_secret.id = "v1".into();
        incoming_secret.current_value = "".into();
        incoming_secret.secret = true;

        let local_env = Environment {
            id: "e1".into(),
            workspace_id: "w1".into(),
            name: "Prod".into(),
            variables: vec![local_secret],
            revision: 1,
        };
        let incoming_env = Environment {
            id: "e1".into(),
            workspace_id: "w1".into(),
            name: "Prod Renamed".into(),
            variables: vec![incoming_secret],
            revision: 2,
        };

        let merged = merge_environment_preserve_local(&local_env, &incoming_env);
        assert_eq!(merged.name, "Prod Renamed");
        assert_eq!(merged.variables[0].initial_value, "local-init-secret");
        assert_eq!(merged.variables[0].current_value, "local-runtime-secret");

        let mut local_req = RequestItem::new("Get", HttpMethod::Get, "https://api.test/me");
        local_req.id = "r1".into();
        local_req.headers = vec![kv("h1", "Authorization", "Bearer my-local", "Bearer my-init")];
        local_req.auth = AuthConfig::Bearer {
            token: "local-bearer".into(),
        };
        let mut incoming_req = local_req.clone();
        incoming_req.name = "Get Me".into();
        incoming_req.headers = vec![kv("h1", "Authorization", "", "")];
        incoming_req.auth = AuthConfig::Bearer {
            token: String::new(),
        };

        let local_col = Collection {
            id: "c1".into(),
            workspace_id: "w1".into(),
            name: "API".into(),
            description: None,
            auth: AuthConfig::None,
            variables: vec![],
            pre_request_script: String::new(),
            test_script: String::new(),
            folders: vec![],
            requests: vec![local_req],
            revision: 1,
        };
        let incoming_col = Collection {
            requests: vec![incoming_req],
            revision: 2,
            ..local_col.clone()
        };
        let merged_col = merge_collection_preserve_local(&local_col, &incoming_col);
        assert_eq!(merged_col.requests[0].name, "Get Me");
        assert_eq!(merged_col.requests[0].headers[0].value, "Bearer my-local");
        assert_eq!(merged_col.requests[0].headers[0].initial_value, "Bearer my-init");
        assert!(matches!(&merged_col.requests[0].auth, AuthConfig::Bearer { token } if token == "local-bearer"));
    }
}
