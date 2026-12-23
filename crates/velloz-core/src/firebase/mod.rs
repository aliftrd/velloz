use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FirebaseConfig {
    pub api_key: String,
    pub database_url: String,
    pub project_id: String,
}

/// Generates recommended Firebase Realtime Database security rules for Velloz workspaces.
pub fn generate_security_rules() -> String {
    serde_json::json!({
        "rules": {
            "workspaces": {
                "$workspaceId": {
                    ".read": "auth != null && data.child('members').child(auth.uid).exists()",
                    ".write": "auth != null && (data.child('members').child(auth.uid).val() === 'owner' || data.child('members').child(auth.uid).val() === 'editor')"
                }
            }
        }
    })
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_valid_json_security_rules() {
        let raw = generate_security_rules();
        let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert!(parsed["rules"]["workspaces"]["$workspaceId"][".read"].is_string());
    }
}
