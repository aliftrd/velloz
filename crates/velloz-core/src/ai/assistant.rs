use crate::models::{BodyConfig, HttpMethod, HttpResponse, RequestItem};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum AiProvider {
    #[default]
    SmartLocal,
    Gemini,
    OpenAi,
    Ollama,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiAction {
    FixResponse,
    Visualize,
    WriteTests,
    Debug,
    Explore,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantInput {
    pub action: AiAction,
    pub request: RequestItem,
    pub response: Option<HttpResponse>,
    pub custom_prompt: Option<String>,
    #[serde(default)]
    pub provider: AiProvider,
    pub api_key: Option<String>,
    pub base_url: Option<String>,
    pub model: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiDiagnosticItem {
    pub severity: String,
    pub title: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRequestPatch {
    pub label: String,
    pub description: String,
    pub set_header: Option<(String, String)>,
    pub set_test_script: Option<String>,
    pub set_pre_request_script: Option<String>,
    #[serde(default)]
    pub disable_ssl_verify: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSuggestedEndpoint {
    pub name: String,
    pub method: String,
    pub url: String,
    pub description: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiAssistantResult {
    pub action: AiAction,
    pub source: String,
    pub title: String,
    pub summary: String,
    pub diagnostics: Vec<AiDiagnosticItem>,
    pub generated_code: Option<String>,
    pub code_language: Option<String>,
    pub patches: Vec<AiRequestPatch>,
    pub suggested_endpoints: Vec<AiSuggestedEndpoint>,
}

fn find_unresolved_vars(req: &RequestItem) -> Vec<String> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"\{\{\s*([^{}\s]+)\s*\}\}").expect("valid regex"));
    let mut found = Vec::new();
    let mut scan = |s: &str| {
        for cap in re.captures_iter(s) {
            let k = cap[1].to_string();
            if !found.contains(&k) {
                found.push(k);
            }
        }
    };
    scan(&req.url);
    for h in &req.headers {
        if h.enabled {
            scan(&h.key);
            scan(&h.value);
        }
    }
    if let BodyConfig::Raw { content, .. } = &req.body {
        scan(content);
    }
    found
}

/// Deterministic offline Smart Local analyzer (zero API key required) covering all 5 Postbot actions.
pub fn run_smart_local(
    action: AiAction,
    request: &RequestItem,
    response: Option<&HttpResponse>,
) -> AiAssistantResult {
    let unresolved = find_unresolved_vars(request);

    match action {
        AiAction::WriteTests => {
            let status = response.map(|r| r.status).unwrap_or(200);
            let mut lines = vec![
                format!("vz.test('Status code is {status}', () => {{"),
                format!("  vz.expect(vz.response.code).to.eql({status});"),
                "});".to_string(),
                "".to_string(),
                "vz.test('Response time is under 2000ms', () => {".to_string(),
                "  vz.expect(vz.response.responseTime).to.be.below(2000);".to_string(),
                "});".to_string(),
            ];
            if let Some(resp) = response {
                if let Ok(json_val) = serde_json::from_str::<serde_json::Value>(&resp.body) {
                    lines.push(String::new());
                    lines.push("vz.test('Response is valid JSON', () => {".to_string());
                    lines.push("  const data = vz.response.json();".to_string());
                    lines.push("  vz.expect(data).to.be.an('object');".to_string());
                    if let Some(obj) = json_val.as_object() {
                        for key in obj.keys().take(3) {
                            lines.push(format!("  vz.expect(data).to.have.property('{key}');"));
                        }
                    }
                    lines.push("});".to_string());
                }
            }
            let script = lines.join("\n");
            AiAssistantResult {
                action,
                source: "smart-local".into(),
                title: "Generated Test Suite".into(),
                summary: format!(
                    "Generated {} test assertions for {} {}.",
                    if response.is_some() { "status, latency & JSON" } else { "baseline status & latency" },
                    request.method.as_str(),
                    request.name
                ),
                diagnostics: vec![AiDiagnosticItem {
                    severity: "ok".into(),
                    title: "Velloz vz.test() script ready".into(),
                    detail: "Apply the patch below to save this test script directly onto the request.".into(),
                }],
                generated_code: Some(script.clone()),
                code_language: Some("javascript".into()),
                patches: vec![AiRequestPatch {
                    label: "Apply Test Script".into(),
                    description: "Sets the generated vz.test assertions as the request Post-response script.".into(),
                    set_header: None,
                    set_test_script: Some(script),
                    set_pre_request_script: None,
                    disable_ssl_verify: false,
                }],
                suggested_endpoints: vec![],
            }
        }
        AiAction::FixResponse => {
            let mut diagnostics = Vec::new();
            let mut patches = Vec::new();
            if !unresolved.is_empty() {
                diagnostics.push(AiDiagnosticItem {
                    severity: "warning".into(),
                    title: "Unresolved template variables detected".into(),
                    detail: format!("Check active environment for: {}", unresolved.join(", ")),
                });
            }
            if let Some(resp) = response {
                match resp.status {
                    401 | 403 => {
                        diagnostics.push(AiDiagnosticItem {
                            severity: "error".into(),
                            title: format!("HTTP {} Authentication/Authorization Failure", resp.status),
                            detail: "The server rejected credentials or missing Authorization header.".into(),
                        });
                        patches.push(AiRequestPatch {
                            label: "Add Bearer Token Header".into(),
                            description: "Adds Authorization: Bearer {{token}} header.".into(),
                            set_header: Some(("Authorization".into(), "Bearer {{token}}".into())),
                            set_test_script: None,
                            set_pre_request_script: None,
                            disable_ssl_verify: false,
                        });
                    }
                    400 | 415 | 422 => {
                        diagnostics.push(AiDiagnosticItem {
                            severity: "error".into(),
                            title: format!("HTTP {} Payload / Media-Type Error", resp.status),
                            detail: "Verify JSON body syntax and Content-Type header.".into(),
                        });
                        patches.push(AiRequestPatch {
                            label: "Set Content-Type: application/json".into(),
                            description: "Ensures the server parses the request payload as JSON.".into(),
                            set_header: Some(("Content-Type".into(), "application/json".into())),
                            set_test_script: None,
                            set_pre_request_script: None,
                            disable_ssl_verify: false,
                        });
                    }
                    404 => diagnostics.push(AiDiagnosticItem {
                        severity: "error".into(),
                        title: "HTTP 404 Not Found".into(),
                        detail: "Verify route path, HTTP method, and trailing slashes.".into(),
                    }),
                    429 => diagnostics.push(AiDiagnosticItem {
                        severity: "warning".into(),
                        title: "HTTP 429 Too Many Requests".into(),
                        detail: "Rate limit hit. Check Retry-After response header.".into(),
                    }),
                    s if s >= 500 => diagnostics.push(AiDiagnosticItem {
                        severity: "error".into(),
                        title: format!("HTTP {s} Upstream Server Error"),
                        detail: "The target service encountered an internal error.".into(),
                    }),
                    _ => diagnostics.push(AiDiagnosticItem {
                        severity: "ok".into(),
                        title: format!("HTTP {} OK", resp.status),
                        detail: "No critical response errors detected.".into(),
                    }),
                }
            } else {
                diagnostics.push(AiDiagnosticItem {
                    severity: "info".into(),
                    title: "No response captured yet".into(),
                    detail: "Send the request first so Postbot can diagnose status and headers.".into(),
                });
            }

            AiAssistantResult {
                action,
                source: "smart-local".into(),
                title: "Response Diagnosis & Fixes".into(),
                summary: format!(
                    "Found {} diagnostic item(s) and {} actionable patch(es).",
                    diagnostics.len(),
                    patches.len()
                ),
                diagnostics,
                generated_code: None,
                code_language: None,
                patches,
                suggested_endpoints: vec![],
            }
        }
        AiAction::Visualize => {
            let script = r#"const template = `
<style>
  body { font-family: ui-sans-serif, system-ui, sans-serif; padding: 12px; }
  table { border-collapse: collapse; width: 100%; border: 2px solid #111; }
  th, td { border: 1px solid #ddd; padding: 6px 10px; text-align: left; font-size: 12px; }
  th { background: #FDE047; font-weight: 800; }
</style>
<h3>Velloz Response Visualizer</h3>
<pre id="out"></pre>
<script>
  document.getElementById('out').textContent = JSON.stringify(window.__VELLOZ_DATA__, null, 2);
</script>`;
vz.visualizer.set(template, vz.response.json());"#
                .to_string();

            AiAssistantResult {
                action,
                source: "smart-local".into(),
                title: "Response Visualizer Template".into(),
                summary: "Generated a sandbox-safe HTML visualizer script for vz.visualizer.set().".into(),
                diagnostics: vec![],
                generated_code: Some(script.clone()),
                code_language: Some("javascript".into()),
                patches: vec![AiRequestPatch {
                    label: "Apply Visualizer Script".into(),
                    description: "Sets vz.visualizer.set(...) in the Scripts (Post-response) tab.".into(),
                    set_header: None,
                    set_test_script: Some(script),
                    set_pre_request_script: None,
                    disable_ssl_verify: false,
                }],
                suggested_endpoints: vec![],
            }
        }
        AiAction::Debug => {
            let mut diagnostics = Vec::new();
            if request.url.trim().is_empty() {
                diagnostics.push(AiDiagnosticItem {
                    severity: "error".into(),
                    title: "Empty Request URL".into(),
                    detail: "Enter a target URL before sending.".into(),
                });
            }
            if !unresolved.is_empty() {
                diagnostics.push(AiDiagnosticItem {
                    severity: "warning".into(),
                    title: "Variables Referenced".into(),
                    detail: format!("Ensure these variables are defined: {}", unresolved.join(", ")),
                });
            }
            if matches!(request.method, HttpMethod::Post | HttpMethod::Put | HttpMethod::Patch) {
                let has_ct = request
                    .headers
                    .iter()
                    .any(|h| h.enabled && h.key.eq_ignore_ascii_case("content-type"));
                if !has_ct {
                    diagnostics.push(AiDiagnosticItem {
                        severity: "info".into(),
                        title: "Implicit Content-Type".into(),
                        detail: "No explicit Content-Type header set; Velloz will infer it from the body mode.".into(),
                    });
                }
            }
            if let BodyConfig::Raw { language, content } = &request.body {
                if language.eq_ignore_ascii_case("json") && !content.trim().is_empty() {
                    if let Err(err) = serde_json::from_str::<serde_json::Value>(content) {
                        diagnostics.push(AiDiagnosticItem {
                            severity: "warning".into(),
                            title: "Raw JSON Syntax Check".into(),
                            detail: format!("JSON parser note (may contain {{{{vars}}}}): {err}"),
                        });
                    }
                }
            }
            if diagnostics.is_empty() {
                diagnostics.push(AiDiagnosticItem {
                    severity: "ok".into(),
                    title: "Request Configuration Healthy".into(),
                    detail: "URL, headers, and body look structurally valid.".into(),
                });
            }
            AiAssistantResult {
                action,
                source: "smart-local".into(),
                title: "Request & Pipeline Debug Report".into(),
                summary: format!("Inspected {} {} with {} finding(s).", request.method.as_str(), request.url, diagnostics.len()),
                diagnostics,
                generated_code: None,
                code_language: None,
                patches: vec![],
                suggested_endpoints: vec![],
            }
        }
        AiAction::Explore => {
            let base = request.url.trim_end_matches('/').to_string();
            let suggested = if base.is_empty() {
                vec![]
            } else {
                vec![
                    AiSuggestedEndpoint {
                        name: "List Resources".into(),
                        method: "GET".into(),
                        url: base.clone(),
                        description: "Fetch paginated list of resources".into(),
                    },
                    AiSuggestedEndpoint {
                        name: "Create Resource".into(),
                        method: "POST".into(),
                        url: base.clone(),
                        description: "Create a new resource item".into(),
                    },
                    AiSuggestedEndpoint {
                        name: "Get Resource by ID".into(),
                        method: "GET".into(),
                        url: format!("{base}/{{{{id}}}}"),
                        description: "Fetch a single item by identifier".into(),
                    },
                    AiSuggestedEndpoint {
                        name: "Delete Resource".into(),
                        method: "DELETE".into(),
                        url: format!("{base}/{{{{id}}}}"),
                        description: "Delete a resource by identifier".into(),
                    },
                ]
            };
            AiAssistantResult {
                action,
                source: "smart-local".into(),
                title: "Explore Related Endpoints".into(),
                summary: format!("Suggested {} sibling REST endpoints based on {}.", suggested.len(), request.url),
                diagnostics: vec![],
                generated_code: None,
                code_language: None,
                patches: vec![],
                suggested_endpoints: suggested,
            }
        }
    }
}

/// Runs Postbot AI Assistant with optional external LLM enrichment (Gemini, OpenAI, Ollama)
/// and deterministic Smart Local fallback.
pub async fn run_assistant(input: AiAssistantInput) -> AiAssistantResult {
    let mut local = run_smart_local(input.action.clone(), &input.request, input.response.as_ref());
    if input.provider == AiProvider::SmartLocal {
        return local;
    }

    let prompt = format!(
        "You are Velloz Postbot API Assistant. Action: {:?}. Request: {} {}. User prompt: {}. Concisely summarize diagnosis and suggestions.",
        input.action,
        input.request.method.as_str(),
        input.request.url,
        input.custom_prompt.as_deref().unwrap_or("")
    );

    let llm_result = match input.provider {
        AiProvider::Ollama => {
            let base = input
                .base_url
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or("http://127.0.0.1:11434");
            let model = input
                .model
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or("llama3.2");
            call_ollama(base, model, &prompt).await
        }
        AiProvider::OpenAi => {
            let key = input.api_key.as_deref().unwrap_or_default();
            let base = input
                .base_url
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or("https://api.openai.com/v1");
            let model = input
                .model
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or("gpt-4o-mini");
            call_openai(base, key, model, &prompt).await
        }
        AiProvider::Gemini => {
            let key = input.api_key.as_deref().unwrap_or_default();
            let model = input
                .model
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or("gemini-2.0-flash");
            call_gemini(key, model, &prompt).await
        }
        AiProvider::SmartLocal => return local,
    };

    match llm_result {
        Ok(text) if !text.trim().is_empty() => {
            local.source = format!("{:?}", input.provider).to_lowercase();
            local.summary = text;
        }
        Err(err) => {
            local.diagnostics.insert(
                0,
                AiDiagnosticItem {
                    severity: "warning".into(),
                    title: format!("Provider {:?} unreachable — using Smart Local fallback", input.provider),
                    detail: err.to_string(),
                },
            );
        }
        _ => {}
    }
    local
}

async fn call_ollama(base: &str, model: &str, prompt: &str) -> anyhow::Result<String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()?;
    let resp: serde_json::Value = client
        .post(format!("{}/api/generate", base.trim_end_matches('/')))
        .json(&serde_json::json!({ "model": model, "prompt": prompt, "stream": false }))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(resp["response"].as_str().unwrap_or_default().to_string())
}

async fn call_openai(base: &str, api_key: &str, model: &str, prompt: &str) -> anyhow::Result<String> {
    if api_key.trim().is_empty() {
        anyhow::bail!("OpenAI API key is not configured");
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()?;
    let resp: serde_json::Value = client
        .post(format!("{}/chat/completions", base.trim_end_matches('/')))
        .bearer_auth(api_key)
        .json(&serde_json::json!({
            "model": model,
            "messages": [{ "role": "user", "content": prompt }]
        }))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(resp["choices"][0]["message"]["content"]
        .as_str()
        .unwrap_or_default()
        .to_string())
}

async fn call_gemini(api_key: &str, model: &str, prompt: &str) -> anyhow::Result<String> {
    if api_key.trim().is_empty() {
        anyhow::bail!("Gemini API key is not configured");
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(20))
        .build()?;
    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
    );
    let resp: serde_json::Value = client
        .post(url)
        .json(&serde_json::json!({
            "contents": [{ "parts": [{ "text": prompt }] }]
        }))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(resp["candidates"][0]["content"]["parts"][0]["text"]
        .as_str()
        .unwrap_or_default()
        .to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::HttpMethod;

    #[test]
    fn generates_offline_tests_and_explores_endpoints() {
        let req = RequestItem::new("Get Profile", HttpMethod::Get, "https://api.velloz.dev/users");
        let tests = run_smart_local(AiAction::WriteTests, &req, None);
        assert!(tests.generated_code.unwrap().contains("vz.test"));

        let explored = run_smart_local(AiAction::Explore, &req, None);
        assert_eq!(explored.suggested_endpoints.len(), 4);
    }
}
