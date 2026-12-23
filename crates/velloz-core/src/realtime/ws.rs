use anyhow::Result;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use tokio::net::TcpStream;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

/// Opens an async WebSocket connection via `tokio-tungstenite`.
pub async fn connect_websocket(url: &str) -> Result<WebSocketStream<MaybeTlsStream<TcpStream>>> {
    let (stream, _) = connect_async(url).await?;
    Ok(stream)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum WsEventKind {
    Open,
    Sent,
    Received,
    Error,
    Close,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WsEvent {
    pub connection_id: String,
    pub kind: WsEventKind,
    pub payload: String,
    pub is_binary: bool,
    pub timestamp: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_ws_event() {
        let ev = WsEvent {
            connection_id: "ws-1".into(),
            kind: WsEventKind::Open,
            payload: "connected".into(),
            is_binary: false,
            timestamp: Utc::now(),
        };
        let json = serde_json::to_string(&ev).unwrap();
        assert!(json.contains("\"kind\":\"open\""));
    }
}
