use anyhow::Result;
use std::net::SocketAddr;
use std::path::PathBuf;
use tracing_subscriber::EnvFilter;
use velloz_core::teamserver::{TeamDb, build_team_server_router};

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    let port: u16 = std::env::var("VELLOZ_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3746);

    let db_path = std::env::var("VELLOZ_DB")
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("./velloz-server.db"));

    let force_reset_setup = std::env::args().any(|a| a == "--reset-setup-code");
    let db = TeamDb::open(&db_path)?;

    if let Some(code) = db.ensure_setup_code(force_reset_setup)? {
        println!("========================================");
        println!("  Velloz Server First-Run Setup Code");
        println!("  Code: {code}");
        println!("  (Single-use — creates the Owner)");
        println!("========================================");
    }

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("velloz-server listening on http://{addr} (db: {})", db_path.display());
    axum::serve(
        listener,
        build_team_server_router(db).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
