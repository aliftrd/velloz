use crate::models::{ApiKeyLocation, AuthConfig, BodyConfig, RequestItem};
use crate::vars::rawbody::{sanitize_raw_body, strip_json_comments};
use crate::vars::{VariableContext, interpolate};
use base64::Engine as _;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CodegenTarget {
    Curl,
    Go,
    JsFetch,
    NodejsAxios,
    Python,
    Powershell,
    Dart,
    RustReqwest,
}

impl CodegenTarget {
    pub fn from_name(name: &str) -> anyhow::Result<Self> {
        match name.trim().to_lowercase().as_str() {
            "curl" => Ok(Self::Curl),
            "go" => Ok(Self::Go),
            "js-fetch" | "fetch" => Ok(Self::JsFetch),
            "nodejs-axios" | "axios" => Ok(Self::NodejsAxios),
            "python" => Ok(Self::Python),
            "powershell" => Ok(Self::Powershell),
            "dart" => Ok(Self::Dart),
            "rust-reqwest" | "rust" => Ok(Self::RustReqwest),
            other => anyhow::bail!("unsupported codegen target {other:?}"),
        }
    }
}

fn build_full_url(req: &RequestItem, ctx: &VariableContext) -> String {
    let mut raw = interpolate(&req.url, ctx).trim().to_string();
    if raw.is_empty() {
        return "http://localhost".to_string();
    }
    if !raw.contains("://") {
        raw = format!("http://{raw}");
    }
    let Ok(mut parsed) = url::Url::parse(&raw) else {
        return raw;
    };
    {
        let mut qp = parsed.query_pairs_mut();
        for p in req.params.iter().filter(|p| p.enabled && !p.key.is_empty()) {
            qp.append_pair(&interpolate(&p.key, ctx), &interpolate(&p.value, ctx));
        }
        if let AuthConfig::ApiKey {
            key,
            value,
            location: ApiKeyLocation::Query,
        } = &req.auth
        {
            if !key.is_empty() {
                qp.append_pair(&interpolate(key, ctx), &interpolate(value, ctx));
            }
        }
    }
    parsed.to_string()
}

fn collect_effective_headers(req: &RequestItem, ctx: &VariableContext) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut has_ct = false;

    for h in req.headers.iter().filter(|h| h.enabled && !h.key.is_empty()) {
        let k = interpolate(&h.key, ctx);
        let v = interpolate(&h.value, ctx);
        if k.eq_ignore_ascii_case("content-type") {
            has_ct = true;
        }
        out.push((k, v));
    }

    if !has_ct {
        match &req.body {
            BodyConfig::Raw { language, .. } => {
                let ct = match language.to_lowercase().as_str() {
                    "" | "json" => "application/json",
                    "xml" => "application/xml",
                    "html" => "text/html",
                    _ => "text/plain",
                };
                out.push(("Content-Type".into(), ct.into()));
            }
            BodyConfig::UrlEncoded { .. } => {
                out.push((
                    "Content-Type".into(),
                    "application/x-www-form-urlencoded".into(),
                ));
            }
            BodyConfig::Graphql { .. } => {
                out.push(("Content-Type".into(), "application/json".into()));
            }
            _ => {}
        }
    }

    match &req.auth {
        AuthConfig::Bearer { token } if !token.is_empty() => {
            out.push((
                "Authorization".into(),
                format!("Bearer {}", interpolate(token, ctx)),
            ));
        }
        AuthConfig::Basic { username, password } => {
            let creds = format!(
                "{}:{}",
                interpolate(username, ctx),
                interpolate(password, ctx)
            );
            let encoded = base64::engine::general_purpose::STANDARD.encode(creds.as_bytes());
            out.push(("Authorization".into(), format!("Basic {encoded}")));
        }
        AuthConfig::ApiKey {
            key,
            value,
            location: ApiKeyLocation::Header,
        } if !key.is_empty() => {
            out.push((interpolate(key, ctx), interpolate(value, ctx)));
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
            out.push((
                "Authorization".into(),
                format!("{prefix} {}", interpolate(token, ctx)),
            ));
        }
        _ => {}
    }

    out
}

fn build_body_preview(req: &RequestItem, ctx: &VariableContext) -> String {
    match &req.body {
        BodyConfig::Raw { language, content } => {
            sanitize_raw_body(&interpolate(content, ctx), language)
        }
        BodyConfig::UrlEncoded { entries } => {
            let mut ser = url::form_urlencoded::Serializer::new(String::new());
            for kv in entries.iter().filter(|e| e.enabled && !e.key.is_empty()) {
                ser.append_pair(&interpolate(&kv.key, ctx), &interpolate(&kv.value, ctx));
            }
            ser.finish()
        }
        BodyConfig::Graphql {
            query,
            variables,
            operation_name,
        } => {
            let mut payload = serde_json::json!({
                "query": interpolate(query, ctx),
            });
            if let Some(op) = operation_name.as_deref().filter(|s| !s.is_empty()) {
                payload["operationName"] = serde_json::Value::String(op.to_string());
            }
            let vars_raw = strip_json_comments(&interpolate(variables, ctx));
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&vars_raw) {
                payload["variables"] = v;
            }
            serde_json::to_string_pretty(&payload).unwrap_or_default()
        }
        _ => String::new(),
    }
}

fn escape_single(s: &str) -> String {
    s.replace('\'', "'\\''")
}

/// Generates ready-to-run HTTP client snippets for 8 targets with resolved variables & auth.
pub fn generate_snippet(
    req: &RequestItem,
    ctx: &VariableContext,
    target: CodegenTarget,
) -> String {
    let url = build_full_url(req, ctx);
    let method = req.method.as_str();
    let headers = collect_effective_headers(req, ctx);
    let body = build_body_preview(req, ctx);

    match target {
        CodegenTarget::Curl => {
            let mut lines = vec![format!(
                "curl --location --request {method} '{}'",
                escape_single(&url)
            )];
            for (k, v) in &headers {
                lines.push(format!(
                    "  --header '{}: {}'",
                    escape_single(k),
                    escape_single(v)
                ));
            }
            if let BodyConfig::FormData { entries } = &req.body {
                for fd in entries.iter().filter(|e| e.enabled && !e.key.is_empty()) {
                    let k = escape_single(&interpolate(&fd.key, ctx));
                    if fd.is_file {
                        let fp = fd.file_path.as_deref().unwrap_or(&fd.value);
                        lines.push(format!("  --form '{k}=@\"{fp}\"'"));
                    } else {
                        let v = interpolate(&fd.value, ctx);
                        lines.push(format!("  --form '{k}=\"{v}\"'"));
                    }
                }
            } else if !body.is_empty() {
                lines.push(format!("  --data-raw '{}'", escape_single(&body)));
            }
            lines.join(" \\\n")
        }
        CodegenTarget::Powershell => {
            let mut s = String::from("$headers = @{\n");
            for (k, v) in &headers {
                s.push_str(&format!("  {k:?} = {v:?}\n"));
            }
            s.push_str("}\n");
            if !body.is_empty() {
                s.push_str(&format!("$body = @'\n{body}\n'@\n\n"));
                s.push_str(&format!(
                    "Invoke-RestMethod -Uri '{url}' -Method {method} -Headers $headers -Body $body"
                ));
            } else {
                s.push_str(&format!(
                    "Invoke-RestMethod -Uri '{url}' -Method {method} -Headers $headers"
                ));
            }
            s
        }
        CodegenTarget::Go => {
            let mut s = String::from("package main\n\nimport (\n\t\"fmt\"\n\t\"io\"\n\t\"net/http\"\n");
            if !body.is_empty() {
                s.push_str("\t\"strings\"\n");
            }
            s.push_str(")\n\nfunc main() {\n");
            if !body.is_empty() {
                s.push_str(&format!("\tpayload := strings.NewReader({body:?})\n"));
                s.push_str(&format!(
                    "\treq, err := http.NewRequest({method:?}, {url:?}, payload)\n"
                ));
            } else {
                s.push_str(&format!(
                    "\treq, err := http.NewRequest({method:?}, {url:?}, nil)\n"
                ));
            }
            s.push_str("\tif err != nil {\n\t\tpanic(err)\n\t}\n");
            for (k, v) in &headers {
                s.push_str(&format!("\treq.Header.Add({k:?}, {v:?})\n"));
            }
            s.push_str("\tresp, err := http.DefaultClient.Do(req)\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer resp.Body.Close()\n\tbody, _ := io.ReadAll(resp.Body)\n\tfmt.Println(string(body))\n}");
            s
        }
        CodegenTarget::JsFetch => {
            let mut s = String::from("const headers = new Headers();\n");
            for (k, v) in &headers {
                s.push_str(&format!("headers.append({k:?}, {v:?});\n"));
            }
            s.push_str(&format!(
                "\nconst response = await fetch({url:?}, {{\n  method: {method:?},\n  headers,\n"
            ));
            if !body.is_empty() {
                s.push_str(&format!("  body: {body:?},\n"));
            }
            s.push_str("});\nconst result = await response.text();\nconsole.log(result);");
            s
        }
        CodegenTarget::NodejsAxios => {
            let mut s = format!(
                "import axios from 'axios';\n\nconst response = await axios.request({{\n  method: {:?},\n  url: {url:?},\n  headers: {{\n",
                method.to_lowercase()
            );
            for (k, v) in &headers {
                s.push_str(&format!("    {k:?}: {v:?},\n"));
            }
            s.push_str("  },\n");
            if !body.is_empty() {
                s.push_str(&format!("  data: {body:?},\n"));
            }
            s.push_str("});\nconsole.log(response.data);");
            s
        }
        CodegenTarget::Python => {
            let mut s = format!("import requests\n\nurl = {url:?}\nheaders = {{\n");
            for (k, v) in &headers {
                s.push_str(&format!("    {k:?}: {v:?},\n"));
            }
            s.push_str("}\n");
            if !body.is_empty() {
                s.push_str(&format!("payload = {body:?}\n"));
                s.push_str(&format!(
                    "response = requests.request({method:?}, url, headers=headers, data=payload)\n"
                ));
            } else {
                s.push_str(&format!(
                    "response = requests.request({method:?}, url, headers=headers)\n"
                ));
            }
            s.push_str("print(response.text)");
            s
        }
        CodegenTarget::Dart => {
            let mut s = format!(
                "import 'package:dio/dio.dart';\n\nFuture<void> main() async {{\n  final dio = Dio();\n  final response = await dio.request(\n    {url:?},\n    options: Options(\n      method: {method:?},\n      headers: {{\n"
            );
            for (k, v) in &headers {
                s.push_str(&format!("        {k:?}: {v:?},\n"));
            }
            s.push_str("      },\n    ),\n");
            if !body.is_empty() {
                s.push_str(&format!("    data: {body:?},\n"));
            }
            s.push_str("  );\n  print(response.data);\n}");
            s
        }
        CodegenTarget::RustReqwest => {
            let mut s = format!(
                "let client = reqwest::Client::new();\nlet res = client\n    .request(reqwest::Method::{method}, {url:?})\n"
            );
            for (k, v) in &headers {
                s.push_str(&format!("    .header({k:?}, {v:?})\n"));
            }
            if !body.is_empty() {
                s.push_str(&format!("    .body({body:?})\n"));
            }
            s.push_str("    .send()\n    .await?;\nprintln!(\"{}\", res.text().await?);");
            s
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::HttpMethod;

    #[test]
    fn generates_curl_with_interpolated_url_and_auth() {
        let mut ctx = VariableContext::default();
        ctx.environment
            .insert("baseUrl".into(), "https://api.velloz.dev".into());
        ctx.environment.insert("tok".into(), "secret123".into());
        let mut req = RequestItem::new("Users", HttpMethod::Post, "{{baseUrl}}/users");
        req.auth = AuthConfig::Bearer {
            token: "{{tok}}".into(),
        };
        req.body = BodyConfig::Raw {
            language: "json".into(),
            content: "{\n  // comment\n  \"ok\": true,\n}".into(),
        };
        let snippet = generate_snippet(&req, &ctx, CodegenTarget::Curl);
        assert!(snippet.contains("https://api.velloz.dev/users"));
        assert!(snippet.contains("Authorization: Bearer secret123"));
        assert!(snippet.contains("Content-Type: application/json"));
        assert!(!snippet.contains("// comment"));
    }
}
