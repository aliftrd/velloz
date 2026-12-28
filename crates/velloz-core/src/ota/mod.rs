use anyhow::Result;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const DEFAULT_GITHUB_REPO: &str = "aliftrd/velloz";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OtaManifest {
    pub version: String,
    pub notes: String,
    pub download_url: String,
    pub sha256: String,
    #[serde(default)]
    pub prerelease: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OtaUpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub available: bool,
    pub release_notes: Option<String>,
    pub download_url: Option<String>,
    pub sha256: Option<String>,
    pub source: String,
    pub message: String,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OtaProgressEvent {
    pub stage: String,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub message: String,
}

/// Normalizes a GitHub repository URL or `owner/repo` string.
pub fn normalize_github_repo(raw: &str) -> Result<String> {
    let s = raw
        .trim()
        .trim_start_matches("https://github.com/")
        .trim_start_matches("http://github.com/")
        .trim_start_matches("github.com/")
        .trim_matches('/')
        .trim_end_matches(".git");
    if s.is_empty() {
        return Ok(DEFAULT_GITHUB_REPO.to_string());
    }
    let parts: Vec<&str> = s.split('/').collect();
    if parts.len() != 2 || parts[0].trim().is_empty() || parts[1].trim().is_empty() {
        anyhow::bail!("GitHub repository must be formatted as owner/repo");
    }
    Ok(format!("{}/{}", parts[0].trim(), parts[1].trim()))
}

/// Compares two semantic version strings (e.g. `v1.0.0` vs `1.2.0`).
pub fn compare_semver(a: &str, b: &str) -> Ordering {
    let parse = |s: &str| -> (u64, u64, u64) {
        let core = s.trim().trim_start_matches('v').split('-').next().unwrap_or("");
        let mut nums = core.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
        (
            nums.next().unwrap_or(0),
            nums.next().unwrap_or(0),
            nums.next().unwrap_or(0),
        )
    };
    parse(a).cmp(&parse(b))
}

/// Verifies a downloaded OTA artifact against an expected hex SHA-256 checksum.
pub fn verify_sha256(bytes: &[u8], expected_hex: &str) -> bool {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let actual = hex::encode(hasher.finalize());
    actual.eq_ignore_ascii_case(expected_hex.trim())
}

/// Checks either a custom JSON manifest URL or GitHub Releases API for a newer Velloz version.
pub async fn check_for_update(
    github_repo: Option<&str>,
    custom_manifest_url: Option<&str>,
) -> Result<OtaUpdateInfo> {
    let client = reqwest::Client::builder()
        .user_agent(format!("Velloz/{CURRENT_VERSION}"))
        .timeout(std::time::Duration::from_secs(15))
        .build()?;

    if let Some(url) = custom_manifest_url.filter(|s| !s.trim().is_empty()) {
        let manifest: OtaManifest = client.get(url).send().await?.error_for_status()?.json().await?;
        let available = compare_semver(&manifest.version, CURRENT_VERSION) == Ordering::Greater;
        return Ok(OtaUpdateInfo {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: manifest.version.clone(),
            available,
            release_notes: Some(manifest.notes),
            download_url: Some(manifest.download_url),
            sha256: Some(manifest.sha256),
            source: url.to_string(),
            message: if available {
                format!("Update {} is available", manifest.version)
            } else {
                "You are running the latest version.".to_string()
            },
            checked_at: Utc::now().to_rfc3339(),
        });
    }

    let repo = normalize_github_repo(github_repo.unwrap_or(DEFAULT_GITHUB_REPO))?;
    let api_url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let resp = client.get(&api_url).send().await?;
    if resp.status().as_u16() == 404 {
        return Ok(OtaUpdateInfo {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: CURRENT_VERSION.to_string(),
            available: false,
            release_notes: None,
            download_url: None,
            sha256: None,
            source: format!("github:{repo}"),
            message: "No published GitHub releases found yet.".to_string(),
            checked_at: Utc::now().to_rfc3339(),
        });
    }
    let body: serde_json::Value = resp.error_for_status()?.json().await?;
    let latest = body["tag_name"]
        .as_str()
        .unwrap_or(CURRENT_VERSION)
        .trim_start_matches('v')
        .to_string();
    let available = compare_semver(&latest, CURRENT_VERSION) == Ordering::Greater;
    Ok(OtaUpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: latest.clone(),
        available,
        release_notes: body["body"].as_str().map(String::from),
        download_url: body["html_url"].as_str().map(String::from),
        sha256: None,
        source: format!("github:{repo}"),
        message: if available {
            format!("Release v{latest} is available")
        } else {
            "Velloz is up to date.".to_string()
        },
        checked_at: Utc::now().to_rfc3339(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn verifies_ota_checksum_and_semver() {
        let payload = b"velloz-release-binary";
        let mut hasher = Sha256::new();
        hasher.update(payload);
        let hex = hex::encode(hasher.finalize());
        assert!(verify_sha256(payload, &hex));
        assert!(!verify_sha256(payload, "deadbeef"));
        assert_eq!(compare_semver("v1.2.0", "1.0.0"), Ordering::Greater);
        assert_eq!(
            normalize_github_repo("https://github.com/aliftrd/velloz.git").unwrap(),
            "aliftrd/velloz"
        );
        assert_eq!(normalize_github_repo("").unwrap(), "aliftrd/velloz");
    }
}
