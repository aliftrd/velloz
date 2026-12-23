use crate::vars::{VariableContext, interpolate};

/// Strips `//` line comments, `/* */` block comments, and trailing commas
/// before `}` or `]` outside of JSON string literals (ported from GoPost `vars/rawbody.go`).
pub fn strip_json_comments(src: &str) -> String {
    if src.is_empty() {
        return String::new();
    }

    let bytes = src.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut in_string = false;
    let mut escaped = false;
    let mut i = 0;

    while i < bytes.len() {
        let c = bytes[i];
        if in_string {
            out.push(c);
            if escaped {
                escaped = false;
            } else if c == b'\\' {
                escaped = true;
            } else if c == b'"' {
                in_string = false;
            }
            i += 1;
            continue;
        }

        if c == b'"' {
            in_string = true;
            out.push(c);
            i += 1;
            continue;
        }

        if c == b'/' && i + 1 < bytes.len() {
            let next = bytes[i + 1];
            if next == b'/' {
                let line_start = out
                    .iter()
                    .rposition(|&b| b == b'\n')
                    .map(|p| p + 1)
                    .unwrap_or(0);
                let only_indent = out[line_start..]
                    .iter()
                    .all(|&b| b == b' ' || b == b'\t');
                if only_indent {
                    out.truncate(line_start);
                    i += 2;
                    while i < bytes.len() && bytes[i] != b'\n' {
                        i += 1;
                    }
                    if i < bytes.len() && bytes[i] == b'\n' {
                        i += 1;
                    }
                    continue;
                }
                i += 2;
                while i < bytes.len() && bytes[i] != b'\r' && bytes[i] != b'\n' {
                    i += 1;
                }
                continue;
            }
            if next == b'*' {
                i += 2;
                while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                    i += 1;
                }
                if i + 1 < bytes.len() {
                    i += 2;
                } else {
                    i = bytes.len();
                }
                continue;
            }
        }

        out.push(c);
        i += 1;
    }

    // Pass 2: strip trailing commas before `}` or `]` outside string literals.
    let mut cleaned = Vec::with_capacity(out.len());
    in_string = false;
    escaped = false;
    let mut idx = 0;
    while idx < out.len() {
        let c = out[idx];
        if in_string {
            cleaned.push(c);
            if escaped {
                escaped = false;
            } else if c == b'\\' {
                escaped = true;
            } else if c == b'"' {
                in_string = false;
            }
            idx += 1;
            continue;
        }
        if c == b'"' {
            in_string = true;
            cleaned.push(c);
            idx += 1;
            continue;
        }
        if c == b',' {
            let mut j = idx + 1;
            while j < out.len()
                && matches!(out[j], b' ' | b'\t' | b'\r' | b'\n')
            {
                j += 1;
            }
            if j < out.len() && matches!(out[j], b'}' | b']') {
                idx += 1;
                continue;
            }
        }
        cleaned.push(c);
        idx += 1;
    }

    String::from_utf8(cleaned).unwrap_or_else(|_| src.to_string())
}

/// Sanitizes raw body according to language (strips JSON comments/trailing commas or `//` text lines).
pub fn sanitize_raw_body(raw: &str, language: &str) -> String {
    match language.trim().to_lowercase().as_str() {
        "" | "json" => strip_json_comments(raw),
        "text" => raw
            .lines()
            .filter(|line| !line.trim_start().starts_with("//"))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => raw.to_string(),
    }
}

/// Interpolates raw request body templates while preserving formatting.
pub fn interpolate_raw_body(body: &str, ctx: &VariableContext) -> String {
    interpolate(body, ctx)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interpolates_json_body_placeholders() {
        let mut ctx = VariableContext::default();
        ctx.environment.insert("userId".into(), "42".into());
        ctx.environment.insert("token".into(), "abc".into());

        let raw = r#"{"id": {{userId}}, "token": "{{token}}"}"#;
        assert_eq!(
            interpolate_raw_body(raw, &ctx),
            r#"{"id": 42, "token": "abc"}"#
        );
    }

    #[test]
    fn strips_json_comments_and_trailing_commas() {
        let src = "{\n  // comment line\n  \"url\": \"https://example.com//keep\",\n  \"a\": 1, /* block */\n}";
        let cleaned = strip_json_comments(src);
        let parsed: serde_json::Value = serde_json::from_str(&cleaned).unwrap();
        assert_eq!(parsed["url"], "https://example.com//keep");
        assert_eq!(parsed["a"], 1);
    }
}
