use crate::models::{Collection, Environment};

/// Strips local `current_value` overrides and masks secret initial values
/// before pushing environments or collections to Git folders or remote team servers.
pub fn sanitize_environment_for_sync(env: &Environment) -> Environment {
    let mut sanitized = env.clone();
    for var in &mut sanitized.variables {
        var.current_value.clear();
        if var.secret {
            var.initial_value.clear();
        }
    }
    sanitized
}

pub fn sanitize_collection_for_sync(col: &Collection) -> Collection {
    let mut sanitized = col.clone();
    for var in &mut sanitized.variables {
        var.current_value.clear();
        if var.secret {
            var.initial_value.clear();
        }
    }
    sanitized
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::EnvVariable;

    #[test]
    fn strips_current_and_secret_values_on_sync() {
        let mut secret = EnvVariable::new("API_KEY", "super-secret");
        secret.secret = true;
        let mut normal = EnvVariable::new("BASE_URL", "https://api.velloz.dev");
        normal.current_value = "http://localhost:8080".into();

        let env = Environment {
            id: "e1".into(),
            workspace_id: "w1".into(),
            name: "Dev".into(),
            variables: vec![secret, normal],
            revision: 1,
        };

        let out = sanitize_environment_for_sync(&env);
        assert!(out.variables[0].initial_value.is_empty());
        assert!(out.variables[0].current_value.is_empty());
        assert_eq!(out.variables[1].initial_value, "https://api.velloz.dev");
        assert!(out.variables[1].current_value.is_empty());
    }
}
