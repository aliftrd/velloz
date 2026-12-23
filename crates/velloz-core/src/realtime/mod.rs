pub mod sse;
pub mod ws;

use crate::models::KeyValue;
use crate::realtime::sse::{SsePacket, parse_sse_block};
use crate::realtime::ws::{WsEvent, WsEventKind};
use anyhow::Result;
use chrono::Utc;
use futures_util::{SinkExt, StreamExt};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use tokio_tungstenite::tungstenite::Message;

struct WsConnHandle {
    tx: mpsc::UnboundedSender<Message>,
    task: JoinHandle<()>,
}

/// Manages active WebSocket & SSE connections and emits live events to the desktop UI.
#[derive(Clone)]
pub struct RealtimeManager {
    on_ws: Arc<dyn Fn(WsEvent) + Send + Sync>,
    on_sse: Arc<dyn Fn(SsePacket) + Send + Sync>,
    ws_map: Arc<Mutex<HashMap<String, WsConnHandle>>>,
    sse_map: Arc<Mutex<HashMap<String, JoinHandle<()>>>>,
}

impl RealtimeManager {
    pub fn new<F1, F2>(on_ws: F1, on_sse: F2) -> Self
    where
        F1: Fn(WsEvent) + Send + Sync + 'static,
        F2: Fn(SsePacket) + Send + Sync + 'static,
    {
        Self {
            on_ws: Arc::new(on_ws),
            on_sse: Arc::new(on_sse),
            ws_map: Arc::new(Mutex::new(HashMap::new())),
            sse_map: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub async fn connect_ws(&self, connection_id: String, url: String) -> Result<()> {
        self.disconnect_ws(&connection_id);
        let stream = ws::connect_websocket(&url).await?;
        let (mut write, mut read) = stream.split();
        let (tx, mut rx) = mpsc::unbounded_channel::<Message>();

        (self.on_ws)(WsEvent {
            connection_id: connection_id.clone(),
            kind: WsEventKind::Open,
            payload: format!("Connected to {url}"),
            is_binary: false,
            timestamp: Utc::now(),
        });

        let on_ws = self.on_ws.clone();
        let ws_map = self.ws_map.clone();
        let cid = connection_id.clone();

        let task = tokio::spawn(async move {
            let write_task = tokio::spawn(async move {
                while let Some(msg) = rx.recv().await {
                    if write.send(msg).await.is_err() {
                        break;
                    }
                }
            });

            while let Some(frame) = read.next().await {
                match frame {
                    Ok(Message::Text(txt)) => {
                        (on_ws)(WsEvent {
                            connection_id: cid.clone(),
                            kind: WsEventKind::Received,
                            payload: txt.to_string(),
                            is_binary: false,
                            timestamp: Utc::now(),
                        });
                    }
                    Ok(Message::Binary(bin)) => {
                        (on_ws)(WsEvent {
                            connection_id: cid.clone(),
                            kind: WsEventKind::Received,
                            payload: String::from_utf8_lossy(&bin).into_owned(),
                            is_binary: true,
                            timestamp: Utc::now(),
                        });
                    }
                    Ok(Message::Close(_)) => break,
                    Err(err) => {
                        (on_ws)(WsEvent {
                            connection_id: cid.clone(),
                            kind: WsEventKind::Error,
                            payload: err.to_string(),
                            is_binary: false,
                            timestamp: Utc::now(),
                        });
                        break;
                    }
                    _ => {}
                }
            }

            write_task.abort();
            ws_map.lock().unwrap().remove(&cid);
            (on_ws)(WsEvent {
                connection_id: cid,
                kind: WsEventKind::Close,
                payload: "Disconnected".to_string(),
                is_binary: false,
                timestamp: Utc::now(),
            });
        });

        self.ws_map
            .lock()
            .unwrap()
            .insert(connection_id, WsConnHandle { tx, task });
        Ok(())
    }

    pub fn send_ws(&self, connection_id: &str, payload: String, is_binary: bool) -> Result<()> {
        let guard = self.ws_map.lock().unwrap();
        let handle = guard
            .get(connection_id)
            .ok_or_else(|| anyhow::anyhow!("WebSocket connection {connection_id} is not connected"))?;
        let msg = if is_binary {
            Message::Binary(payload.clone().into_bytes().into())
        } else {
            Message::Text(payload.clone().into())
        };
        handle.tx.send(msg)?;
        (self.on_ws)(WsEvent {
            connection_id: connection_id.to_string(),
            kind: WsEventKind::Sent,
            payload,
            is_binary,
            timestamp: Utc::now(),
        });
        Ok(())
    }

    pub fn disconnect_ws(&self, connection_id: &str) {
        if let Some(handle) = self.ws_map.lock().unwrap().remove(connection_id) {
            let _ = handle.tx.send(Message::Close(None));
            handle.task.abort();
        }
    }

    pub async fn connect_sse(
        &self,
        connection_id: String,
        url: String,
        headers: Vec<KeyValue>,
        verify_ssl: bool,
    ) -> Result<()> {
        self.disconnect_sse(&connection_id);

        let mut hdr_map = HeaderMap::new();
        hdr_map.insert(reqwest::header::ACCEPT, HeaderValue::from_static("text/event-stream"));
        hdr_map.insert(reqwest::header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
        for h in headers.into_iter().filter(|h| h.enabled && !h.key.is_empty()) {
            if let (Ok(k), Ok(v)) = (
                HeaderName::from_bytes(h.key.as_bytes()),
                HeaderValue::from_str(&h.value),
            ) {
                hdr_map.insert(k, v);
            }
        }

        let client = reqwest::Client::builder()
            .danger_accept_invalid_certs(!verify_ssl)
            .build()?;
        let resp = client.get(&url).headers(hdr_map).send().await?;
        if resp.status().as_u16() >= 400 {
            anyhow::bail!("SSE server returned HTTP {}", resp.status().as_u16());
        }

        (self.on_sse)(SsePacket {
            connection_id: connection_id.clone(),
            event: "open".to_string(),
            id: None,
            data: format!("Stream opened: {url}"),
            timestamp: Utc::now(),
        });

        let on_sse = self.on_sse.clone();
        let sse_map = self.sse_map.clone();
        let cid = connection_id.clone();

        let task = tokio::spawn(async move {
            let mut stream = resp.bytes_stream();
            let mut buf = String::new();
            while let Some(chunk) = stream.next().await {
                match chunk {
                    Ok(bytes) => {
                        buf.push_str(&String::from_utf8_lossy(&bytes));
                        while let Some(idx) = buf.find("\n\n") {
                            let block = buf[..idx].to_string();
                            buf = buf[idx + 2..].to_string();
                            if let Some(pkt) = parse_sse_block(&cid, &block) {
                                (on_sse)(pkt);
                            }
                        }
                    }
                    Err(err) => {
                        (on_sse)(SsePacket {
                            connection_id: cid.clone(),
                            event: "error".to_string(),
                            id: None,
                            data: err.to_string(),
                            timestamp: Utc::now(),
                        });
                        break;
                    }
                }
            }
            sse_map.lock().unwrap().remove(&cid);
            (on_sse)(SsePacket {
                connection_id: cid,
                event: "close".to_string(),
                id: None,
                data: "Stream closed".to_string(),
                timestamp: Utc::now(),
            });
        });

        self.sse_map.lock().unwrap().insert(connection_id, task);
        Ok(())
    }

    pub fn disconnect_sse(&self, connection_id: &str) {
        if let Some(task) = self.sse_map.lock().unwrap().remove(connection_id) {
            task.abort();
        }
    }
}
