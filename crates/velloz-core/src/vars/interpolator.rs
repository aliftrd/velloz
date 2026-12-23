use chrono::Utc;
use rand::Rng;
use regex::Regex;
use std::collections::HashMap;
use std::sync::OnceLock;
use uuid::Uuid;

/// Scoped variable resolution context.
/// Precedence: Iteration Data > Environment > Collection > Global.
#[derive(Debug, Clone, Default)]
pub struct VariableContext {
    pub globals: HashMap<String, String>,
    pub collection: HashMap<String, String>,
    pub environment: HashMap<String, String>,
    pub iteration_data: HashMap<String, String>,
}

impl VariableContext {
    pub fn resolve(&self, name: &str) -> Option<String> {
        if name.starts_with('$') {
            return resolve_dynamic_var(name);
        }
        self.iteration_data
            .get(name)
            .or_else(|| self.environment.get(name))
            .or_else(|| self.collection.get(name))
            .or_else(|| self.globals.get(name))
            .cloned()
    }
}

/// Resolves Velloz's 9 built-in dynamic variables.
pub fn resolve_dynamic_var(name: &str) -> Option<String> {
    let mut rng = rand::rng();
    match name {
        "$guid" | "$uuid" => Some(Uuid::new_v4().to_string()),
        "$timestamp" => Some(Utc::now().timestamp().to_string()),
        "$isoTimestamp" => Some(Utc::now().to_rfc3339()),
        "$randomInt" => Some(rng.random_range(0..=1000).to_string()),
        "$randomEmail" => {
            let suffix: u32 = rng.random_range(1000..99999);
            Some(format!("user{suffix}@example.com"))
        }
        "$randomUserName" => {
            let suffix: u32 = rng.random_range(100..9999);
            Some(format!("velloz_user_{suffix}"))
        }
        "$randomFullName" => {
            const FIRST: &[&str] = &["Aoi", "Ren", "Sora", "Mika", "Kai", "Yuki"];
            const LAST: &[&str] = &["Tanaka", "Sato", "Suzuki", "Takahashi", "Watanabe", "Ito"];
            let f = FIRST[rng.random_range(0..FIRST.len())];
            let l = LAST[rng.random_range(0..LAST.len())];
            Some(format!("{f} {l}"))
        }
        "$randomAlphaNumeric" => {
            const CHARS: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
            let c = CHARS[rng.random_range(0..CHARS.len())] as char;
            Some(c.to_string())
        }
        _ => None,
    }
}

/// Replaces `{{varName}}` occurrences using the provided scoped context.
/// Unresolved placeholders remain intact.
pub fn interpolate(input: &str, ctx: &VariableContext) -> String {
    static VAR_RE: OnceLock<Regex> = OnceLock::new();
    let re = VAR_RE.get_or_init(|| Regex::new(r"\{\{\s*([^{}\s]+)\s*\}\}").expect("valid regex"));

    re.replace_all(input, |caps: &regex::Captures| {
        let key = &caps[1];
        ctx.resolve(key).unwrap_or_else(|| caps[0].to_string())
    })
    .into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_by_precedence_chain() {
        let mut ctx = VariableContext::default();
        ctx.globals.insert("host".into(), "global.local".into());
        ctx.collection.insert("host".into(), "col.local".into());
        ctx.environment.insert("host".into(), "env.local".into());
        ctx.iteration_data.insert("host".into(), "iter.local".into());

        assert_eq!(interpolate("https://{{host}}/v1", &ctx), "https://iter.local/v1");

        ctx.iteration_data.remove("host");
        assert_eq!(interpolate("https://{{host}}/v1", &ctx), "https://env.local/v1");

        ctx.environment.remove("host");
        assert_eq!(interpolate("https://{{host}}/v1", &ctx), "https://col.local/v1");

        ctx.collection.remove("host");
        assert_eq!(interpolate("https://{{host}}/v1", &ctx), "https://global.local/v1");
    }

    #[test]
    fn resolves_all_nine_dynamic_variables() {
        let ctx = VariableContext::default();
        let vars = [
            "$guid",
            "$uuid",
            "$timestamp",
            "$isoTimestamp",
            "$randomInt",
            "$randomEmail",
            "$randomUserName",
            "$randomFullName",
            "$randomAlphaNumeric",
        ];
        for v in vars {
            let out = interpolate(&format!("{{{{{v}}}}}"), &ctx);
            assert!(!out.contains("{{"), "failed to resolve dynamic var {v}");
            assert!(!out.is_empty());
        }
    }
}
