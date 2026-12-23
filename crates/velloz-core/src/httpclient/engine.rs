use crate::httpclient::cookiejar::{format_cookie_header, matching_cookies};
use crate::models::{
    ApiKeyLocation, AuthConfig, BodyConfig, CookieItem, HttpResponse, KeyValue, RequestItem,
    ResponseTiming,
};
use crate::scripting::runtime::{
    ScriptPhase, ScriptRequestInfo, ScriptResponseContext, run_script_full,
};
use crate::vars::rawbody::{sanitize_raw_body, strip_json_comments};
use crate::vars::{VariableContext, interpolate};
use anyhow::{Context, Result};
use base64::Engine as _;
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use std::time::{Duration, Instant};
use uuid::Uuid;

/// Executes an HTTP request with variable interpolation, JSON comment stripping,
/// auth injection, optional CookieJar attachment, and timing telemetry.
pub async fn execute_http_request(
    req: &RequestItem,
    ctx: &VariableContext,
) -> Result<HttpResponse> {
    execute_http_request_with_cookies(req, ctx, &[]).await
}

pub async fn execute_http_request_with_cookies(
    req: &RequestItem,
    ctx: &VariableContext,
    stored_cookies: &[CookieItem],
) -> Result<HttpResponse> {
    let mut effective_ctx = ctx.clone();
    let req_info = ScriptRequestInfo {
        id: req.id.clone(),
        name: req.name.clone(),
        method: req.method.as_str().to_string(),
        url: req.url.clone(),
        headers: req
            .headers
            .iter()
            .filter(|h| h.enabled && !h.key.is_empty())
            .map(|h| (h.key.clone(), h.value.clone()))
            .collect(),
        body: match &req.body {
            BodyConfig::Raw { content, .. } => content.clone(),
            _ => String::new(),
        },
        iteration: 0,
    };

    let pre_result = run_script_full(
        &req.pre_request_script,
        ScriptPhase::PreRequest,
        &effective_ctx,
        Some(&req_info),
        None,
    );
    let mut env_updates = pre_result.env_updates.clone();
    let mut global_updates = pre_result.global_updates.clone();

    for (k, v) in pre_result.env_updates {
        match v {
            Some(val) => {
                effective_ctx.environment.insert(k, val);
            }
            None => {
                effective_ctx.environment.remove(&k);
            }
        }
    }
    for (k, v) in pre_result.global_updates {
        match v {
            Some(val) => {
                effective_ctx.globals.insert(k, val);
            }
            None => {
                effective_ctx.globals.remove(&k);
            }
        }
    }
    for (k, v) in pre_result.collection_updates {
        match v {
            Some(val) => {
                effective_ctx.collection.insert(k, val);
            }
            None => {
                effective_ctx.collection.remove(&k);
            }
        }
    }
    let ctx = &effective_ctx;

    let mut raw_url = interpolate(&req.url, ctx).trim().to_string();
    if !raw_url.contains("://") && !raw_url.is_empty() {
        raw_url = format!("http://{raw_url}");
    }
    let mut url =
        url::Url::parse(&raw_url).with_context(|| format!("invalid request URL: {}", req.url))?;

    let existing_pairs: std::collections::HashSet<(String, String)> = url
        .query_pairs()
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    for param in req.params.iter().filter(|p| p.enabled && !p.key.is_empty()) {
        let k = interpolate(&param.key, ctx);
        let v = interpolate(&param.value, ctx);
        if !existing_pairs.contains(&(k.clone(), v.clone())) {
            url.query_pairs_mut().append_pair(&k, &v);
        }
    }

    let mut headers = HeaderMap::new();
    let mut has_content_type = false;
    let mut has_cookie = false;

    for h in req.headers.iter().filter(|h| h.enabled && !h.key.is_empty()) {
        let k = interpolate(&h.key, ctx);
        let v = interpolate(&h.value, ctx);
        if k.eq_ignore_ascii_case("content-type") {
            has_content_type = true;
        }
        if k.eq_ignore_ascii_case("cookie") {
            has_cookie = true;
        }
        if let (Ok(name), Ok(val)) = (
            HeaderName::from_bytes(k.as_bytes()),
            HeaderValue::from_str(&v),
        ) {
            headers.insert(name, val);
        }
    }

    if req.settings.use_cookie_jar && !has_cookie && !stored_cookies.is_empty() {
        if let Some(host) = url.host_str() {
            let matched = matching_cookies(stored_cookies, host, url.path());
            if !matched.is_empty() {
                if let Ok(val) = HeaderValue::from_str(&format_cookie_header(&matched)) {
                    headers.insert(reqwest::header::COOKIE, val);
                }
            }
        }
    }

    match &req.auth {
        AuthConfig::Bearer { token } if !token.is_empty() => {
            let resolved = interpolate(token, ctx);
            if let Ok(val) = HeaderValue::from_str(&format!("Bearer {resolved}")) {
                headers.insert(reqwest::header::AUTHORIZATION, val);
            }
        }
        AuthConfig::Basic { username, password } => {
            let creds = format!(
                "{}:{}",
                interpolate(username, ctx),
                interpolate(password, ctx)
            );
            let encoded = base64::engine::general_purpose::STANDARD.encode(creds.as_bytes());
            if let Ok(val) = HeaderValue::from_str(&format!("Basic {encoded}")) {
                headers.insert(reqwest::header::AUTHORIZATION, val);
            }
        }
        AuthConfig::ApiKey {
            key,
            value,
            location,
        } if !key.is_empty() => {
            let k = interpolate(key, ctx);
            let v = interpolate(value, ctx);
            match location {
                ApiKeyLocation::Header => {
                    if let (Ok(name), Ok(val)) = (
                        HeaderName::from_bytes(k.as_bytes()),
                        HeaderValue::from_str(&v),
                    ) {
                        headers.insert(name, val);
                    }
                }
                ApiKeyLocation::Query => {
                    url.query_pairs_mut().append_pair(&k, &v);
                }
            }
        }
        AuthConfig::OAuth2 {
            access_token: Some(token),
            header_prefix,
            ..
        } if !token.is_empty() => {
            let prefix = header_prefix
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or("Bearer");
            let resolved = interpolate(token, ctx);
            if let Ok(val) = HeaderValue::from_str(&format!("{prefix} {resolved}")) {
                headers.insert(reqwest::header::AUTHORIZATION, val);
            }
        }
        _ => {}
    }

    if !has_content_type {
        if let BodyConfig::Raw { language, .. } = &req.body {
            let ct = match language.to_lowercase().as_str() {
                "" | "json" => "application/json",
                "xml" => "application/xml",
                "html" => "text/html",
                _ => "text/plain",
            };
            headers.insert(reqwest::header::CONTENT_TYPE, HeaderValue::from_static(ct));
        }
    }

    let mut client_builder = reqwest::Client::builder()
        .timeout(Duration::from_millis(req.settings.timeout_ms))
        .danger_accept_invalid_certs(!req.settings.verify_ssl)
        .referer(!req.settings.remove_referer_on_redirect);

    match req.settings.http_version.to_lowercase().as_str() {
        "http1" | "http/1.x" | "1.1" => {
            client_builder = client_builder.http1_only();
        }
        "http2" | "http/2" | "2" if url.scheme() == "http" => {
            client_builder = client_builder.http2_prior_knowledge();
        }
        _ => {}
    }

    if req.settings.follow_redirects {
        client_builder = client_builder
            .redirect(reqwest::redirect::Policy::limited(req.settings.max_redirects as usize));
    } else {
        client_builder = client_builder.redirect(reqwest::redirect::Policy::none());
    }

    if let Some(proxy_url) = &req.settings.proxy_url {
        if !proxy_url.trim().is_empty() {
            client_builder = client_builder.proxy(reqwest::Proxy::all(proxy_url)?);
        }
    }

    let resolved_url = url.to_string();
    let resolved_method = req.method.as_str().to_string();
    let host_for_cookies = url.host_str().unwrap_or_default().to_string();

    let client = client_builder.build()?;
    let method = reqwest::Method::from_bytes(resolved_method.as_bytes())?;
    let mut builder = client.request(method, url).headers(headers);

    match &req.body {
        BodyConfig::None => {}
        BodyConfig::Raw { language, content } => {
            let sanitized = sanitize_raw_body(&interpolate(content, ctx), language);
            builder = builder.body(sanitized);
        }
        BodyConfig::UrlEncoded { entries } => {
            let pairs: Vec<(String, String)> = entries
                .iter()
                .filter(|e| e.enabled && !e.key.is_empty())
                .map(|e| (interpolate(&e.key, ctx), interpolate(&e.value, ctx)))
                .collect();
            builder = builder.form(&pairs);
        }
        BodyConfig::FormData { entries } => {
            let mut form = reqwest::multipart::Form::new();
            for e in entries.iter().filter(|e| e.enabled && !e.key.is_empty()) {
                let k = interpolate(&e.key, ctx);
                if e.is_file {
                    let path = e
                        .file_path
                        .as_deref()
                        .unwrap_or(&e.value);
                    let data = tokio::fs::read(path).await?;
                    let file_name = std::path::Path::new(path)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("file")
                        .to_string();
                    let part = reqwest::multipart::Part::bytes(data).file_name(file_name);
                    form = form.part(k, part);
                } else {
                    form = form.text(k, interpolate(&e.value, ctx));
                }
            }
            builder = builder.multipart(form);
        }
        BodyConfig::Binary { file_path } => {
            let bytes = tokio::fs::read(file_path).await?;
            builder = builder.body(bytes);
        }
        BodyConfig::Graphql {
            query,
            variables,
            operation_name,
        } => {
            let cleaned_vars = strip_json_comments(&interpolate(variables, ctx));
            let vars_val: serde_json::Value =
                serde_json::from_str(&cleaned_vars).unwrap_or(serde_json::json!({}));
            let payload = serde_json::json!({
                "query": interpolate(query, ctx),
                "variables": vars_val,
                "operationName": operation_name,
            });
            builder = builder.json(&payload);
        }
    }

    let started = Instant::now();
    let resp = builder.send().await?;
    let ttfb_ms = started.elapsed().as_millis() as u64;

    let status = resp.status();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_string();

    let mut resp_cookies = Vec::new();
    for val in resp.headers().get_all(reqwest::header::SET_COOKIE) {
        if let Ok(raw) = val.to_str() {
            if let Some(parsed) = parse_set_cookie(raw, &host_for_cookies) {
                resp_cookies.push(parsed);
            }
        }
    }

    let resp_headers: Vec<KeyValue> = resp
        .headers()
        .iter()
        .map(|(k, v)| KeyValue {
            id: Uuid::new_v4().to_string(),
            key: k.to_string(),
            value: v.to_str().unwrap_or_default().to_string(),
            initial_value: String::new(),
            description: None,
            enabled: true,
            is_file: false,
            file_path: None,
        })
        .collect();

    let download_start = Instant::now();
    let bytes = resp.bytes().await?;
    let download_ms = download_start.elapsed().as_millis() as u64;
    let total_ms = started.elapsed().as_millis() as u64;

    let size_bytes = bytes.len();
    let (body, is_binary) = match String::from_utf8(bytes.to_vec()) {
        Ok(text) => (text, false),
        Err(_) => (
            base64::engine::general_purpose::STANDARD.encode(&bytes),
            true,
        ),
    };

    let status_text = status.canonical_reason().unwrap_or("").to_string();
    let test_ctx = ScriptResponseContext {
        status: status.as_u16(),
        status_text: &status_text,
        response_time_ms: total_ms,
        size_bytes,
        body: &body,
        headers: &resp_headers,
    };
    let post_result = run_script_full(
        &req.test_script,
        ScriptPhase::Test,
        ctx,
        Some(&req_info),
        Some(&test_ctx),
    );
    let mut console_logs = pre_result.console_logs;
    console_logs.extend(post_result.console_logs);
    env_updates.extend(post_result.env_updates);
    global_updates.extend(post_result.global_updates);

    Ok(HttpResponse {
        status: status.as_u16(),
        status_text,
        headers: resp_headers,
        cookies: resp_cookies,
        body,
        is_binary,
        size_bytes,
        timing: ResponseTiming {
            dns_ms: 0,
            tcp_ms: 0,
            tls_ms: 0,
            ttfb_ms,
            download_ms,
            total_ms,
        },
        tests: post_result.tests,
        console_logs,
        visualizer_html: post_result.visualizer_html,
        resolved_url,
        resolved_method,
        content_type,
        env_updates,
        global_updates,
    })
}

fn parse_set_cookie(raw: &str, default_domain: &str) -> Option<CookieItem> {
    let mut parts = raw.split(';');
    let first = parts.next()?.trim();
    let (name, value) = first.split_once('=')?;
    let mut domain = default_domain.to_string();
    let mut path = "/".to_string();
    let mut secure = false;
    let mut http_only = false;
    let mut expires = None;

    for attr in parts {
        let a = attr.trim();
        let lower = a.to_lowercase();
        if lower == "secure" {
            secure = true;
        } else if lower == "httponly" {
            http_only = true;
        } else if let Some((k, v)) = a.split_once('=') {
            match k.trim().to_lowercase().as_str() {
                "domain" => domain = v.trim().to_string(),
                "path" => path = v.trim().to_string(),
                "expires" => expires = Some(v.trim().to_string()),
                _ => {}
            }
        }
    }

    Some(CookieItem {
        id: Uuid::new_v4().to_string(),
        domain,
        path,
        name: name.trim().to_string(),
        value: value.trim().to_string(),
        secure,
        http_only,
        expires,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::HttpMethod;

    #[test]
    fn creates_default_http_request() {
        let req = RequestItem::new("Health", HttpMethod::Get, "https://example.com/health");
        assert_eq!(req.method, HttpMethod::Get);
        assert_eq!(req.settings.timeout_ms, 30_000);
    }

    #[test]
    fn parses_set_cookie_header() {
        let c = parse_set_cookie("sid=abc123; Path=/api; HttpOnly; Secure", "velloz.dev").unwrap();
        assert_eq!(c.name, "sid");
        assert_eq!(c.value, "abc123");
        assert_eq!(c.path, "/api");
        assert!(c.http_only && c.secure);
    }
}
