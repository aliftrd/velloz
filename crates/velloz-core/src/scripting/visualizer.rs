/// Wraps a script visualizer template into sandbox-safe HTML for the Response Visualizer iframe.
pub fn render_visualizer_html(template: &str, data_json: &str) -> String {
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"></head><body>{template}<script>window.__VELLOZ_DATA__ = {data_json};</script></body></html>"
    )
}
