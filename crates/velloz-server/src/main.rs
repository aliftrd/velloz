use anyhow::Result;
use std::net::SocketAddr;
use tracing_subscriber::EnvFilter;
use velloz_core::teamserver::build_team_server_router;

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()))
        .init();

    let port: u16 = std::env::var("VELLOZ_PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3746);

    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!("velloz-server listening on http://{addr}");
    axum::serve(listener, build_team_server_router()).await?;
    Ok(())
}
