use anyhow::Result;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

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
