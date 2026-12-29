use anyhow::{Context, Result};
use axum::{Router, extract::Query, response::Html, routing::get};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::Utc;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OAuth2TokenRequest {
    pub grant_type: String,
    pub token_url: String,
    pub client_id: String,
    pub client_secret: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub code: Option<String>,
    pub redirect_uri: Option<String>,
    pub scope: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OAuth2TokenResponse {
    pub access_token: String,
    pub token_type: Option<String>,
    pub expires_in: Option<u64>,
    pub refresh_token: Option<String>,
    pub scope: Option<String>,
}

/// Fetches an OAuth 2.0 access token for client_credentials, password, or authorization_code grants.
pub async fn fetch_oauth2_token(req: &OAuth2TokenRequest) -> Result<OAuth2TokenResponse> {
    let mut form = HashMap::new();
    form.insert("grant_type", req.grant_type.clone());
    form.insert("client_id", req.client_id.clone());
    if let Some(secret) = &req.client_secret {
        form.insert("client_secret", secret.clone());
    }
    if let Some(scope) = &req.scope {
        form.insert("scope", scope.clone());
    }
    if let Some(username) = &req.username {
        form.insert("username", username.clone());
    }
    if let Some(password) = &req.password {
        form.insert("password", password.clone());
    }
    if let Some(code) = &req.code {
        form.insert("code", code.clone());
    }
    if let Some(redirect_uri) = &req.redirect_uri {
        form.insert("redirect_uri", redirect_uri.clone());
    }

    let client = reqwest::Client::new();
    let resp = client
        .post(&req.token_url)
        .form(&form)
        .send()
        .await?
        .error_for_status()?;
    Ok(resp.json::<OAuth2TokenResponse>().await?)
}

pub const GOOGLE_AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
pub const GOOGLE_TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
pub const GOOGLE_USERINFO_URL: &str = "https://openidconnect.googleapis.com/v1/userinfo";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAuthUser {
    pub sub: String,
    pub email: String,
    pub name: String,
    pub picture: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleAuthSession {
    pub user: GoogleAuthUser,
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct GoogleOAuthConfig {
    pub client_id: String,
    pub client_secret: Option<String>,
}

pub fn generate_pkce_pair() -> (String, String) {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    let verifier = URL_SAFE_NO_PAD.encode(bytes);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    (verifier, challenge)
}

pub fn save_google_session_file(path: &Path, session: &GoogleAuthSession) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).with_context(|| format!("create auth dir {:?}", parent))?;
    }
    let raw = serde_json::to_string_pretty(session)?;
    fs::write(path, raw).with_context(|| format!("write Google session {:?}", path))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

pub fn load_google_session_file(path: &Path) -> Result<Option<GoogleAuthSession>> {
    if !path.exists() {
        return Ok(None);
    }
    let raw =
        fs::read_to_string(path).with_context(|| format!("read Google session {:?}", path))?;
    let session =
        serde_json::from_str(&raw).with_context(|| format!("parse Google session {:?}", path))?;
    Ok(Some(session))
}

pub fn clear_google_session_file(path: &Path) -> Result<()> {
    if path.exists() {
        fs::remove_file(path).with_context(|| format!("remove Google session {:?}", path))?;
    }
    Ok(())
}

pub async fn refresh_google_session_with_endpoint(
    cfg: &GoogleOAuthConfig,
    session: &GoogleAuthSession,
    token_endpoint: &str,
) -> Result<GoogleAuthSession> {
    let Some(refresh_token) = session.refresh_token.as_deref() else {
        anyhow::bail!("Google session expired without refresh token");
    };
    let mut form = HashMap::new();
    form.insert("grant_type", "refresh_token".to_string());
    form.insert("client_id", cfg.client_id.clone());
    form.insert("refresh_token", refresh_token.to_string());
    if let Some(secret) = cfg.client_secret.as_deref().filter(|s| !s.is_empty()) {
        form.insert("client_secret", secret.to_string());
    }
    let resp = reqwest::Client::new()
        .post(token_endpoint)
        .form(&form)
        .send()
        .await
        .context("refresh Google token")?
        .error_for_status()
        .context("Google token refresh rejected")?;
    let tok: OAuth2TokenResponse = resp.json().await.context("parse refreshed Google token")?;
    let expires_at = tok
        .expires_in
        .map(|secs| Utc::now().timestamp() + secs as i64);
    Ok(GoogleAuthSession {
        user: session.user.clone(),
        access_token: tok.access_token,
        refresh_token: tok.refresh_token.or_else(|| session.refresh_token.clone()),
        expires_at,
    })
}

#[derive(Deserialize)]
struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
    error: Option<String>,
}

/// Runs OAuth 2.0 Authorization Code + PKCE over an ephemeral `127.0.0.1` loopback listener.
pub async fn run_google_pkce_login<F>(
    cfg: &GoogleOAuthConfig,
    auth_endpoint: &str,
    token_endpoint: &str,
    userinfo_endpoint: &str,
    timeout: Duration,
    open_browser: F,
) -> Result<GoogleAuthSession>
where
    F: FnOnce(String) -> Result<(), String>,
{
    let client_id = cfg.client_id.trim();
    if client_id.is_empty() {
        anyhow::bail!("Google OAuth Client ID is required");
    }
    let (code_verifier, code_challenge) = generate_pkce_pair();
    let expected_state = Uuid::new_v4().simple().to_string();

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .context("bind loopback callback port")?;
    let port = listener.local_addr()?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}/callback");

    let auth_url = url::Url::parse_with_params(
        auth_endpoint,
        &[
            ("client_id", client_id),
            ("redirect_uri", redirect_uri.as_str()),
            ("response_type", "code"),
            ("scope", "openid email profile"),
            ("code_challenge", code_challenge.as_str()),
            ("code_challenge_method", "S256"),
            ("state", expected_state.as_str()),
            ("access_type", "offline"),
            ("prompt", "select_account consent"),
        ],
    )
    .context("build Google authorize URL")?
    .to_string();

    let (result_tx, result_rx) = oneshot::channel::<Result<String>>();
    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let tx_slot = Arc::new(Mutex::new(Some(result_tx)));
    let sd_slot = Arc::new(Mutex::new(Some(shutdown_tx)));
    let state_check = expected_state.clone();

    let app = Router::new().route(
        "/callback",
        get(move |Query(q): Query<CallbackQuery>| {
            let tx_slot = tx_slot.clone();
            let sd_slot = sd_slot.clone();
            let state_check = state_check.clone();
            async move {
                let outcome = if let Some(err) = q.error {
                    Err(anyhow::anyhow!("Google sign-in denied: {err}"))
                } else if q.state.as_deref() != Some(state_check.as_str()) {
                    Err(anyhow::anyhow!("OAuth state mismatch"))
                } else if let Some(code) = q.code.filter(|c| !c.is_empty()) {
                    Ok(code)
                } else {
                    Err(anyhow::anyhow!("Missing authorization code"))
                };
                let ok = outcome.is_ok();
                if let Some(tx) = tx_slot.lock().unwrap().take() {
                    let _ = tx.send(outcome);
                }
                if let Some(sd) = sd_slot.lock().unwrap().take() {
                    let _ = sd.send(());
                }
                if ok {
                    Html("<html><body style='font-family:system-ui;padding:32px'><h2>Signed in to Velloz</h2><p>You can close this tab and return to Velloz.</p></body></html>")
                } else {
                    Html("<html><body style='font-family:system-ui;padding:32px'><h2>Sign-in failed</h2><p>Return to Velloz to try again.</p></body></html>")
                }
            }
        }),
    );

    let server_handle = tokio::spawn(async move {
        let _ = axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            })
            .await;
    });

    open_browser(auth_url).map_err(|e| anyhow::anyhow!(e))?;

    let code = match tokio::time::timeout(timeout, result_rx).await {
        Ok(Ok(res)) => res?,
        Ok(Err(_)) => anyhow::bail!("OAuth callback channel closed"),
        Err(_) => {
            server_handle.abort();
            anyhow::bail!("Timed out waiting for Google sign-in");
        }
    };

    let mut form = HashMap::new();
    form.insert("grant_type", "authorization_code".to_string());
    form.insert("client_id", client_id.to_string());
    form.insert("code", code);
    form.insert("code_verifier", code_verifier);
    form.insert("redirect_uri", redirect_uri);
    if let Some(secret) = cfg.client_secret.as_deref().filter(|s| !s.is_empty()) {
        form.insert("client_secret", secret.to_string());
    }

    let http = reqwest::Client::new();
    let tok_resp = http
        .post(token_endpoint)
        .form(&form)
        .send()
        .await
        .context("exchange Google authorization code")?;
    if !tok_resp.status().is_success() {
        let status = tok_resp.status();
        let body = tok_resp.text().await.unwrap_or_default();
        anyhow::bail!("Google token exchange failed ({status}): {body}");
    }
    let tok: OAuth2TokenResponse = tok_resp.json().await.context("parse Google token response")?;

    let info_resp = http
        .get(userinfo_endpoint)
        .bearer_auth(&tok.access_token)
        .send()
        .await
        .context("fetch Google userinfo")?
        .error_for_status()
        .context("Google userinfo rejected")?;
    let info: serde_json::Value = info_resp.json().await.context("parse Google userinfo")?;

    let email = info["email"].as_str().unwrap_or_default().to_string();
    let name = info["name"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or(&email)
        .to_string();
    let user = GoogleAuthUser {
        sub: info["sub"].as_str().unwrap_or_default().to_string(),
        email,
        name,
        picture: info["picture"].as_str().map(String::from),
    };
    let expires_at = tok
        .expires_in
        .map(|secs| Utc::now().timestamp() + secs as i64);

    Ok(GoogleAuthSession {
        user,
        access_token: tok.access_token,
        refresh_token: tok.refresh_token,
        expires_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Form, Json, routing::post};
    use serde_json::json;

    #[tokio::test]
    async fn google_pkce_loopback_exchanges_code_verifies_challenge_and_refreshes() {
        let expected_challenge = Arc::new(Mutex::new(String::new()));
        let ec_clone = expected_challenge.clone();

        let mock_app = Router::new()
            .route(
                "/token",
                post(move |Form(params): Form<HashMap<String, String>>| {
                    let ec = ec_clone.clone();
                    async move {
                        if params.get("grant_type").map(String::as_str) == Some("refresh_token") {
                            return Json(json!({
                                "access_token": "refreshed-access-token",
                                "token_type": "Bearer",
                                "expires_in": 3600
                            }));
                        }
                        let verifier = params.get("code_verifier").cloned().unwrap_or_default();
                        let computed = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
                        assert_eq!(computed, *ec.lock().unwrap());
                        assert_eq!(params.get("code").map(String::as_str), Some("test-auth-code"));
                        Json(json!({
                            "access_token": "initial-access-token",
                            "refresh_token": "initial-refresh-token",
                            "token_type": "Bearer",
                            "expires_in": 3600
                        }))
                    }
                }),
            )
            .route(
                "/userinfo",
                get(|| async {
                    Json(json!({
                        "sub": "google-123",
                        "email": "alice@example.com",
                        "name": "Alice Dev",
                        "picture": "https://example.com/a.png"
                    }))
                }),
            );

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mock_addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, mock_app).await;
        });

        let cfg = GoogleOAuthConfig {
            client_id: "test-client-id.apps.googleusercontent.com".into(),
            client_secret: None,
        };
        let ec_capture = expected_challenge.clone();
        let session = run_google_pkce_login(
            &cfg,
            "https://accounts.google.com/o/oauth2/v2/auth",
            &format!("http://{mock_addr}/token"),
            &format!("http://{mock_addr}/userinfo"),
            Duration::from_secs(5),
            move |auth_url| {
                let parsed = url::Url::parse(&auth_url).map_err(|e| e.to_string())?;
                let qp: HashMap<String, String> = parsed.query_pairs().into_owned().collect();
                *ec_capture.lock().unwrap() = qp["code_challenge"].clone();
                let cb = format!("{}?code=test-auth-code&state={}", qp["redirect_uri"], qp["state"]);
                tokio::spawn(async move {
                    let _ = reqwest::get(cb).await;
                });
                Ok(())
            },
        )
        .await
        .unwrap();

        assert_eq!(session.user.email, "alice@example.com");
        assert_eq!(session.user.name, "Alice Dev");
        assert_eq!(session.access_token, "initial-access-token");
        assert_eq!(session.refresh_token.as_deref(), Some("initial-refresh-token"));

        let refreshed = refresh_google_session_with_endpoint(
            &cfg,
            &session,
            &format!("http://{mock_addr}/token"),
        )
        .await
        .unwrap();
        assert_eq!(refreshed.access_token, "refreshed-access-token");
        assert_eq!(refreshed.refresh_token.as_deref(), Some("initial-refresh-token"));
    }

    #[test]
    fn google_session_file_persists_across_restarts_until_cleared() {
        let dir = std::env::temp_dir().join(format!("velloz-auth-test-{}", Uuid::new_v4()));
        let path = dir.join("google_auth_session.json");
        assert!(load_google_session_file(&path).unwrap().is_none());

        let session = GoogleAuthSession {
            user: GoogleAuthUser {
                sub: "google-42".into(),
                email: "user@example.com".into(),
                name: "Test User".into(),
                picture: Some("https://example.com/u.png".into()),
            },
            access_token: "tok-1".into(),
            refresh_token: Some("ref-1".into()),
            expires_at: Some(1), // already expired — must still load cleanly
        };
        save_google_session_file(&path, &session).unwrap();

        let loaded = load_google_session_file(&path).unwrap().unwrap();
        assert_eq!(loaded.user, session.user);
        assert_eq!(loaded.refresh_token.as_deref(), Some("ref-1"));

        clear_google_session_file(&path).unwrap();
        assert!(load_google_session_file(&path).unwrap().is_none());
        let _ = fs::remove_dir_all(&dir);
    }
}
