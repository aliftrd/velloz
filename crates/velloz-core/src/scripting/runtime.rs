use crate::models::TestResult;
use base64::Engine as _;
use hmac::{Hmac, Mac};
use md5::Md5;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ScriptPhase {
    PreRequest,
    Test,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScriptExecutionResult {
    pub tests: Vec<TestResult>,
    pub console_logs: Vec<String>,
    pub env_updates: HashMap<String, Option<String>>,
    pub global_updates: HashMap<String, Option<String>>,
    pub visualizer_html: Option<String>,
}

/// Cryptographic helpers exposed to scripts (`cryptoHelpers`).
pub fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn md5_hex(input: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(input.as_bytes());
    hex::encode(hasher.finalize())
}

pub fn hmac_sha256_hex(secret: &str, data: &str) -> String {
    type HmacSha256 = Hmac<Sha256>;
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("HMAC accepts any key");
    mac.update(data.as_bytes());
    hex::encode(mac.finalize().into_bytes())
}

pub fn hmac_sha256_base64(secret: &str, data: &str) -> String {
    type HmacSha256 = Hmac<Sha256>;
    let mut mac = HmacSha256::new_from_slice(secret.as_bytes()).expect("HMAC accepts any key");
    mac.update(data.as_bytes());
    base64::engine::general_purpose::STANDARD.encode(mac.finalize().into_bytes())
}

/// Executes a pre-request or test script snippet.
/// Ready to be backed by embedded `rquickjs` / `boa_engine` runtime.
pub fn run_script(script: &str, _phase: ScriptPhase) -> ScriptExecutionResult {
    let mut result = ScriptExecutionResult::default();
    if script.trim().is_empty() {
        return result;
    }
    for line in script.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("console.log(") {
            if let Some(inner) = rest.strip_suffix(");").or_else(|| rest.strip_suffix(')')) {
                result
                    .console_logs
                    .push(inner.trim_matches(|c| c == '"' || c == '\'').to_string());
            }
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crypto_helpers_compute_expected_digests() {
        assert_eq!(
            sha256_hex("abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        assert_eq!(md5_hex("velloz").len(), 32);
        assert_eq!(hmac_sha256_hex("key", "msg").len(), 64);
        assert!(!hmac_sha256_base64("key", "msg").is_empty());
    }

    #[test]
    fn captures_console_logs() {
        let res = run_script("console.log('ready');", ScriptPhase::PreRequest);
        assert_eq!(res.console_logs, vec!["ready"]);
    }
}
