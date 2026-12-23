use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SsePacket {
    pub connection_id: String,
    pub event: String,
    pub id: Option<String>,
    pub data: String,
    pub timestamp: DateTime<Utc>,
}

/// Parses a single SSE block (`event:`, `id:`, `data:`) into an `SsePacket`.
pub fn parse_sse_block(connection_id: &str, block: &str) -> Option<SsePacket> {
    let mut event = "message".to_string();
    let mut id = None;
    let mut data_lines = Vec::new();

    for line in block.lines() {
        if let Some(v) = line.strip_prefix("event:") {
            event = v.trim().to_string();
        } else if let Some(v) = line.strip_prefix("id:") {
            id = Some(v.trim().to_string());
        } else if let Some(v) = line.strip_prefix("data:") {
            data_lines.push(v.trim_start().to_string());
        }
    }

    if data_lines.is_empty() {
        return None;
    }

    Some(SsePacket {
        connection_id: connection_id.to_string(),
        event,
        id,
        data: data_lines.join("\n"),
        timestamp: Utc::now(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_sse_packet() {
        let packet = parse_sse_block("sse-1", "event: ping\nid: 7\ndata: hello").unwrap();
        assert_eq!(packet.event, "ping");
        assert_eq!(packet.id.as_deref(), Some("7"));
        assert_eq!(packet.data, "hello");
    }
}
