use crate::models::CookieItem;

/// Domain & path cookie matching helper for the persistent Cookie Jar.
pub fn matching_cookies<'a>(
    cookies: &'a [CookieItem],
    host: &str,
    path: &str,
) -> Vec<&'a CookieItem> {
    cookies
        .iter()
        .filter(|c| {
            let domain = c.domain.trim_start_matches('.');
            let domain_ok = host == domain || host.ends_with(&format!(".{domain}"));
            let path_ok = path.starts_with(if c.path.is_empty() { "/" } else { &c.path });
            domain_ok && path_ok
        })
        .collect()
}

pub fn format_cookie_header(cookies: &[&CookieItem]) -> String {
    cookies
        .iter()
        .map(|c| format!("{}={}", c.name, c.value))
        .collect::<Vec<_>>()
        .join("; ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_subdomains_and_paths() {
        let jar = vec![CookieItem {
            id: "1".into(),
            domain: ".velloz.dev".into(),
            path: "/api".into(),
            name: "sid".into(),
            value: "xyz".into(),
            secure: true,
            http_only: true,
            expires: None,
        }];
        let matched = matching_cookies(&jar, "app.velloz.dev", "/api/v1");
        assert_eq!(format_cookie_header(&matched), "sid=xyz");
        assert!(matching_cookies(&jar, "other.dev", "/api/v1").is_empty());
    }
}
