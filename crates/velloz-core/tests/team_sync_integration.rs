use chrono::{Duration, Utc};
use futures_util::{SinkExt, StreamExt};
use rusqlite::params;
use serde_json::{Value, json};
use std::net::SocketAddr;
use std::time::Duration as StdDuration;
use tokio::sync::oneshot;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use uuid::Uuid;
use velloz_core::models::{AuthConfig, Collection, HttpMethod, RequestItem};
use velloz_core::storage::LocalStore;
use velloz_core::teamserver::{SyncItemType, TeamDb, build_team_server_router, hash_secret};
use velloz_core::teamsync::coordinator::{
    ConflictChoice, TeamSyncState, flush_outbox, queue_collection_upsert,
    queue_item_delete, resolve_conflict, sync_now, ws_url_from_http,
};

async fn spawn_on_port(db: TeamDb, port: u16) -> (String, oneshot::Sender<()>) {
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", port))
        .await
        .unwrap();
    let addr = listener.local_addr().unwrap();
    let (tx, rx) = oneshot::channel::<()>();
    tokio::spawn(async move {
        let _ = axum::serve(
            listener,
            build_team_server_router(db).into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(async move {
            let _ = rx.await;
        })
        .await;
    });
    (format!("http://{addr}"), tx)
}

async fn recv_matching<S>(ws: &mut S, predicate: impl Fn(&Value) -> bool) -> Value
where
    S: StreamExt<Item = Result<WsMessage, tokio_tungstenite::tungstenite::Error>> + Unpin,
{
    tokio::time::timeout(StdDuration::from_secs(5), async {
        while let Some(Ok(msg)) = ws.next().await {
            if let WsMessage::Text(txt) = msg {
                if let Ok(val) = serde_json::from_str::<Value>(&txt) {
                    if predicate(&val) {
                        return val;
                    }
                }
            }
        }
        panic!("WebSocket closed before matching message arrived");
    })
    .await
    .expect("timed out waiting for WebSocket message")
}

#[tokio::test]
async fn end_to_end_eight_collaboration_guarantees() {
    let tmp = std::env::temp_dir().join(format!("velloz-e2e-{}", Uuid::new_v4()));
    let db_path = tmp.join("team.db");
    let db = TeamDb::open(&db_path).unwrap();
    let setup_code = db.ensure_setup_code(false).unwrap().unwrap();
    let (base, shutdown1) = spawn_on_port(db.clone(), 0).await;
    let port: u16 = base.rsplit(':').next().unwrap().parse().unwrap();
    let http = reqwest::Client::new();

    // 1. Setup owner + join valid succeeds; expired, used, and revoked rejected
    let owner: Value = http
        .post(format!("{base}/api/setup"))
        .json(&json!({ "setupCode": setup_code, "name": "Alice", "workspaceName": "HQ" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let owner_token = owner["token"].as_str().unwrap().to_string();
    let owner_id = owner["member"]["id"].as_str().unwrap().to_string();

    let inv_b: Value = http
        .post(format!("{base}/api/invites"))
        .bearer_auth(&owner_token)
        .json(&json!({ "role": "editor" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let code_b = inv_b["code"].as_str().unwrap().to_string();
    let bob_res = http
        .post(format!("{base}/api/join"))
        .json(&json!({ "inviteCode": code_b, "name": "Bob" }))
        .send()
        .await
        .unwrap();
    assert_eq!(bob_res.status(), 200);
    let bob: Value = bob_res.json().await.unwrap();
    let bob_token = bob["token"].as_str().unwrap().to_string();
    let bob_id = bob["member"]["id"].as_str().unwrap().to_string();

    // Used code rejected
    assert_eq!(
        http.post(format!("{base}/api/join"))
            .json(&json!({ "inviteCode": code_b, "name": "Dup" }))
            .send()
            .await
            .unwrap()
            .status(),
        409
    );

    // Revoked code rejected
    let inv_rev: Value = http
        .post(format!("{base}/api/invites"))
        .bearer_auth(&owner_token)
        .json(&json!({ "role": "editor" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    http.delete(format!("{base}/api/invites/{}", inv_rev["id"].as_str().unwrap()))
        .bearer_auth(&owner_token)
        .send()
        .await
        .unwrap();
    assert_eq!(
        http.post(format!("{base}/api/join"))
            .json(&json!({ "inviteCode": inv_rev["code"], "name": "Revoked" }))
            .send()
            .await
            .unwrap()
            .status(),
        410
    );

    // Expired code rejected
    let past = (Utc::now() - Duration::days(2)).to_rfc3339();
    db.conn()
        .lock()
        .unwrap()
        .execute(
            "INSERT INTO invites (id, code_hash, role, created_by, created_at, expires_at)
             VALUES ('expired-int', ?1, 'viewer', ?2, ?3, ?3)",
            params![hash_secret("VZ-EXP9-9999"), owner_id, past],
        )
        .unwrap();
    assert_eq!(
        http.post(format!("{base}/api/join"))
            .json(&json!({ "inviteCode": "VZ-EXP9-9999", "name": "Late" }))
            .send()
            .await
            .unwrap()
            .status(),
        410
    );

    let inv_v: Value = http
        .post(format!("{base}/api/invites"))
        .bearer_auth(&owner_token)
        .json(&json!({ "role": "viewer" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let viewer: Value = http
        .post(format!("{base}/api/join"))
        .json(&json!({ "inviteCode": inv_v["code"], "name": "Vera" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let viewer_token = viewer["token"].as_str().unwrap().to_string();

    let ws = "ws-int";
    let store_a = LocalStore::open_at(tmp.join("a")).unwrap();
    let store_b = LocalStore::open_at(tmp.join("b")).unwrap();
    for s in [&store_a, &store_b] {
        s.save_sync_state(
            ws,
            &TeamSyncState {
                server_url: base.clone(),
                ..Default::default()
            },
        )
        .unwrap();
    }

    // Connect both WS clients before mutations so we can assert no secrets ever appear on WS
    let (mut ws_a, _) =
        tokio_tungstenite::connect_async(ws_url_from_http(&base, &owner_token))
            .await
            .unwrap();
    let (mut ws_b, _) =
        tokio_tungstenite::connect_async(ws_url_from_http(&base, &bob_token))
            .await
            .unwrap();

    // 7 + 8. Presence arrives at B without field value content, and clears when A disconnects
    ws_a.send(WsMessage::Text(
        json!({
            "type": "presence",
            "requestId": "req-presence-1",
            "field": "headers",
            "value": "SECRET_FIELD_CONTENT_MUST_NOT_PASS"
        })
        .to_string()
        .into(),
    ))
    .await
    .unwrap();
    let presence_msg = recv_matching(&mut ws_b, |v| v["type"] == "presence").await;
    assert_eq!(presence_msg["requestId"], "req-presence-1");
    assert_eq!(presence_msg["field"], "headers");
    assert!(!presence_msg.to_string().contains("SECRET_FIELD_CONTENT_MUST_NOT_PASS"));

    // Push a collection containing a secret token; assert secret absent from DB and WS
    let mut col = Collection::new(ws, "Payments");
    let mut req = RequestItem::new("Charge", HttpMethod::Post, "https://api.test/charge");
    req.auth = AuthConfig::Bearer {
        token: "LIVE_SECRET_NEVER_SYNC".into(),
    };
    let req_id = req.id.clone();
    col.requests.push(req);
    store_a.upsert_collection(col.clone()).unwrap();
    queue_collection_upsert(&store_a, ws, &col).unwrap();
    let rep_a = sync_now(&http, &owner_token, &store_a, ws).await.unwrap();
    assert_eq!(rep_a.pushed, 2);

    let ws_sync_msg = recv_matching(&mut ws_b, |v| v["type"] == "sync_update").await;
    assert!(!ws_sync_msg.to_string().contains("LIVE_SECRET_NEVER_SYNC"));

    // Disconnect A -> B receives presence_leave
    ws_a.close(None).await.unwrap();
    let leave_msg = recv_matching(&mut ws_b, |v| {
        v["type"] == "presence_leave" && v["memberId"] == owner_id
    })
    .await;
    assert_eq!(leave_msg["memberId"], owner_id);

    // 2. Restart server with same SQLite file; data persists
    drop(shutdown1);
    drop(db);
    tokio::time::sleep(StdDuration::from_millis(100)).await;
    let db2 = TeamDb::open(&db_path).unwrap();
    let (base2, shutdown2) = spawn_on_port(db2.clone(), port).await;
    assert_eq!(base2, base);

    let rep_b = sync_now(&http, &bob_token, &store_b, ws).await.unwrap();
    assert_eq!(rep_b.pulled, 2);
    assert_eq!(store_b.list_collections(ws).unwrap()[0].name, "Payments");

    // Verify secrets absent in persisted SQLite file bytes too
    let db_rows: Vec<String> = db2
        .conn()
        .lock()
        .unwrap()
        .prepare("SELECT payload FROM sync_items")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .map(Result::unwrap)
        .collect();
    assert!(db_rows.iter().all(|s| !s.contains("LIVE_SECRET_NEVER_SYNC")));
    assert!(db_rows.iter().all(|s| !s.contains("SECRET_FIELD_CONTENT_MUST_NOT_PASS")));

    // 3. Edit while server is offline, restart server, flush outbox delivers edit
    drop(shutdown2);
    tokio::time::sleep(StdDuration::from_millis(100)).await;
    let mut offline_col = store_b.list_collections(ws).unwrap().pop().unwrap();
    offline_col.requests[0].name = "Charge Offline".into();
    store_b.upsert_collection(offline_col.clone()).unwrap();
    queue_collection_upsert(&store_b, ws, &offline_col).unwrap();
    assert!(flush_outbox(&http, &bob_token, &store_b, ws).await.is_err());

    let db3 = TeamDb::open(&db_path).unwrap();
    let (_base3, _shutdown3) = spawn_on_port(db3, port).await;
    let rep_b2 = sync_now(&http, &bob_token, &store_b, ws).await.unwrap();
    assert!(rep_b2.pushed >= 1);

    // 4. Conflicting edit returns 409 and preserves both versions
    let mut col_a_conflict = store_a.list_collections(ws).unwrap().pop().unwrap();
    col_a_conflict.requests[0].name = "Charge Alice".into();
    store_a.upsert_collection(col_a_conflict.clone()).unwrap();
    queue_collection_upsert(&store_a, ws, &col_a_conflict).unwrap();
    let (_, conflicts) = flush_outbox(&http, &owner_token, &store_a, ws).await.unwrap();
    assert_eq!(conflicts.len(), 1);
    assert_eq!(conflicts[0].server_payload["name"], "Charge Offline");
    assert_eq!(
        conflicts[0].local_payload.as_ref().unwrap()["name"],
        "Charge Alice"
    );

    // Alice chooses server version, then deletes request -> 5. deleted on B and stays gone
    resolve_conflict(
        &http,
        &owner_token,
        &store_a,
        ws,
        SyncItemType::Request,
        &req_id,
        ConflictChoice::Server,
    )
    .await
    .unwrap();
    queue_item_delete(
        &store_a,
        ws,
        SyncItemType::Request,
        &req_id,
        None,
        Some(col.id.clone()),
    )
    .unwrap();
    sync_now(&http, &owner_token, &store_a, ws).await.unwrap();
    sync_now(&http, &bob_token, &store_b, ws).await.unwrap();
    assert!(store_b.list_collections(ws).unwrap()[0].requests.is_empty());
    sync_now(&http, &bob_token, &store_b, ws).await.unwrap();
    assert!(store_b.list_collections(ws).unwrap()[0].requests.is_empty());

    // 6. Viewer cannot write; revoked member rejected on API and WS
    let viewer_push = http
        .post(format!("{base}/api/sync/push"))
        .bearer_auth(&viewer_token)
        .json(&json!({
            "items": [{
                "itemType": "collection",
                "itemId": "col-viewer",
                "baseRevision": 0,
                "deleted": false,
                "payload": Collection::new(ws, "No")
            }]
        }))
        .send()
        .await
        .unwrap();
    assert_eq!(viewer_push.status(), 403);

    // Reconnect Bob's WS before revoking him, then assert revoke closes active WS & rejects API/WS
    let (mut ws_b2, _) =
        tokio_tungstenite::connect_async(ws_url_from_http(&base, &bob_token))
            .await
            .unwrap();
    assert_eq!(
        http.delete(format!("{base}/api/members/{bob_id}"))
            .bearer_auth(&owner_token)
            .send()
            .await
            .unwrap()
            .status(),
        200
    );
    let closed = tokio::time::timeout(StdDuration::from_secs(3), async {
        while let Some(msg) = ws_b2.next().await {
            if matches!(msg, Ok(WsMessage::Close(_)) | Err(_)) {
                return true;
            }
        }
        true
    })
    .await
    .unwrap_or(false);
    assert!(closed, "revoked member active WS must be closed");

    assert_eq!(
        http.get(format!("{base}/api/sync/pull?since=0"))
            .bearer_auth(&bob_token)
            .send()
            .await
            .unwrap()
            .status(),
        401
    );
    let ws_err = tokio_tungstenite::connect_async(ws_url_from_http(&base, &bob_token))
        .await
        .unwrap_err();
    assert!(ws_err.to_string().contains("401"), "got ws error: {ws_err}");

    let _ = std::fs::remove_dir_all(&tmp);
}
