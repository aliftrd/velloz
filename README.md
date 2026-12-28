# Velloz — Local API Studio

Desktop API client (Tauri v2, React 19, TypeScript, Rust) with local-first storage and optional self-hosted team sync via `velloz-server`.

- All local features work offline with no account or server.
- Secrets and `current_value` never leave the laptop (stripped on sync, Git export, Postman export, and OpenAPI export; `{{var}}` references are preserved).
- Team device tokens and Google OAuth sessions are stored in the OS keychain (server stores only SHA-256 hashes).

## Google OAuth Desktop Sign-In

Velloz requires signing in with Google OAuth (Authorization Code + PKCE over an ephemeral `http://127.0.0.1:<port>/callback` loopback server). OAuth credentials are **embedded at compile time** and cannot be changed by end users in the app UI.

1. In Google Cloud Console → **APIs & Services → Credentials**, create an **OAuth client ID** of type **Desktop app**.
2. In GitHub Repository **Settings → Secrets and variables → Actions**, add:
   - `VELLOZ_GOOGLE_CLIENT_ID`
   - `VELLOZ_GOOGLE_CLIENT_SECRET`
3. Pushing to `main` (or running the `Build Desktop App` workflow) automatically embeds both secrets into the macOS, Windows, and Linux binaries without storing secrets in Git.
4. For local dev builds, pass them via environment variables:
   ```bash
   VELLOZ_GOOGLE_CLIENT_ID="..." VELLOZ_GOOGLE_CLIENT_SECRET="..." npm run tauri dev
   ```

## Running `velloz-server` (Self-Hosted)

```bash
cargo run --release -p velloz-server
```

Environment variables:
- `VELLOZ_PORT` — listening port (default: `3746`, binds `0.0.0.0`)
- `VELLOZ_DB` — SQLite database path (default: `./velloz-server.db`)

On **first run**, the server prints a single-use setup code (`VZ-XXXX-XXXX`):

```text
========================================
  Velloz Server First-Run Setup Code
  Code: VZ-XXXX-XXXX
  (Single-use — creates the Owner)
========================================
```

In Velloz desktop, open **Team Sync** → **First-Run Owner Setup**, enter the server URL, setup code, and your name. Afterward, the Owner can create single-use `editor` or `viewer` invite codes (default 7-day expiration) and revoke invites or members.

If the first-run code was lost before creating the owner, restart once with `--reset-setup-code`:

```bash
cargo run --release -p velloz-server -- --reset-setup-code
```

## LAN Access

`velloz-server` binds `0.0.0.0:3746` so teammates on the same office LAN can connect using the host PC's LAN IP (for example `http://192.168.1.10:3746`).

1. Find the host IP:
   - macOS/Linux: `ipconfig getifaddr en0` or `hostname -I`
   - Windows: `ipconfig`
2. Allow inbound TCP port `3746` on the host firewall (macOS Firewall, `ufw allow 3746/tcp`, or Windows Defender Firewall).
3. Teammates open **Team Sync** → **Join Team** and enter the URL, invite code, and display name.

> For access across untrusted networks, put `velloz-server` behind a reverse proxy with TLS (HTTPS/WSS) or a private VPN (WireGuard/Tailscale).

## SQLite Backup & Restore

Because SQLite runs in WAL mode, use SQLite's online backup command (safe while the server is running):

```bash
sqlite3 ./velloz-server.db ".backup ./backups/velloz-server-$(date +%F).db"
```

To restore:
1. Stop `velloz-server`.
2. Replace `velloz-server.db` (and remove stale `velloz-server.db-wal` / `velloz-server.db-shm` files).
3. Start `velloz-server` again.

## Running Two Desktop Instances Locally

Set separate data directories using `VELLOZ_DATA_DIR`:

```bash
VELLOZ_DATA_DIR=/tmp/velloz-a ./target/release/bundle/macos/Velloz.app/Contents/MacOS/velloz &
VELLOZ_DATA_DIR=/tmp/velloz-b ./target/release/bundle/macos/Velloz.app/Contents/MacOS/velloz &
```

## Tests

```bash
cargo test --workspace
cargo check --workspace
npm test
npm run typecheck
npm run build
```
