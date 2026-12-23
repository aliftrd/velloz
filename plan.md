# Velloz — Feature Plan & Architecture Blueprint

> **Product:** Velloz — Local API Studio  
> **Target Version:** `1.0.0` (Full Feature Parity Plan)  
> **Stack:** **React + TypeScript** (Frontend) + **Rust + Tauri v2** (Desktop Shell & Backend Core)  
> **Updated:** 2026-12-22

---

## 1. Architecture, Workspace & Binaries

Velloz is organized as a **Tauri v2 + Cargo Workspace + Vite/React** monorepo so the desktop app, standalone MCP stdio server, and standalone Team Collaboration server all share the exact same Rust domain core (`velloz-core`).

| Component / Binary | Path | Purpose |
| --- | --- | --- |
| **Velloz Desktop App** | `src-tauri/` + `src/` | Tauri v2 native desktop app rendering the React + TypeScript UI with Rust Tauri Commands (`invoke`) and typed event streams (`app.emit` / `listen`). |
| **Velloz Shared Core** | `crates/velloz-core/` | Pure-Rust backend library housing domain models, local storage, HTTP/GraphQL/WS/SSE engines, JS scripting runtime, Collection Runner, Mock Server manager, MCP handler, AI assistant, CodeGen, Importer, Team/Firebase/Git sync, and OTA logic. |
| **Velloz MCP Stdio Server** | `crates/velloz-mcp/` | Standalone stdio Model Context Protocol (MCP) binary (`velloz-mcp`) exposing workspaces, collections, requests, environments, and runner to external AI agents. |
| **Velloz Team Server** | `crates/velloz-server/` | Standalone self-hosted HTTP + WebSocket collaboration binary (`velloz-server`) for team workspaces, RBAC, real-time sync, and presence. |
| **React Frontend** | `src/` | React 19 + TypeScript + Vite + Tailwind CSS + CodeMirror 6 implementing the Manga / Comic Neo-Brutalism desktop workbench. |

### Technology Stack
- **Frontend (`package.json`)**
  - `react` 19, `react-dom`, `typescript` 5, `vite` 6
  - `tailwindcss` v4 — Manga / Comic Neo-Brutalism design tokens & Light/Dark Ink themes
  - `@tauri-apps/api` v2 + `@tauri-apps/plugin-dialog` + `@tauri-apps/plugin-opener` + `@tauri-apps/plugin-updater`
  - `@codemirror/view`, `@codemirror/state`, `@codemirror/lang-json`, `@codemirror/lang-javascript`, `@codemirror/autocomplete` — Code editors with inline `{{variable}}` highlighting & completions
  - `@dnd-kit/core` & `@dnd-kit/sortable` — Smooth drag-to-reorder with dashed drop placeholders for tabs, collection tree items (including multi-select), and KV rows
  - `zustand` — Client UI state synced with Rust `WorkbenchSession` persistence
  - `lucide-react` — Crisp UI icon set + custom Velloz SVG brand emblem (`src/assets/icon.png`)
- **Backend (`Cargo.toml` Workspace)**
  - `tauri` v2, `tauri-plugin-dialog`, `tauri-plugin-opener`, `tauri-plugin-updater`
  - `tokio` — Async runtime for concurrent requests, streams, servers, and watchers
  - `reqwest` + `hyper` + `rustls` — HTTP/HTTPS client with custom timing instrumentation (`DNS`, `TCP`, `TLS`, `TTFB`, `Download`, `Total`) and persistent cookie jar
  - `axum` + `tower-http` — Embedded & standalone HTTP/SSE/WS servers (Mock Servers, MCP HTTP/SSE, Team Server)
  - `tokio-tungstenite` — WebSocket client & Team Server real-time presence hub
  - `rquickjs` (or `boa_engine`) — Sandboxed ECMAScript engine for Pre-request & Test scripts (`pm.*`)
  - `serde`, `serde_json`, `serde_yaml`, `uuid`, `sha2`, `hmac`, `md-5`, `base64`, `notify` (Git folder watcher)

### Tauri Typed Event Streams
- `ws:event` — WebSocket lifecycle & message frames
- `sse:event` — Server-Sent Events stream packets
- `mcp:call` — Live AI client MCP tool invocations
- `runner:progress` — Live Collection Runner iteration/request progress
- `mock:hit` — Live Local Mock Server request traffic
- `sync:event` — Remote Team Server, Firebase, or `.velloz` Git folder updates
- `team:presence` — Real-time teammate viewing/editing presence
- `ota:progress` — Live OTA update download, verification, and install status

---

## 2. Design System & Desktop UI Shell

- **Manga / Comic Neo-Brutalism Theme (`src/styles/theme.css`, `src/lib/theme.ts`)**
  - Modeled after KidCat Editor: crisp `#FFFFFF` panels in Light mode (plus optional Dark Ink mode `#0F1014` / `#1A1B22`), 2px `#111111` ink borders on top-level panels only, solid zero-blur hard offset shadows (`2px 2px 0 #111111`), diagonal manga screentone header stripes, and vibrant semantic accents (`Yellow #FDE047`, `Cyan #5CE1E6`, `Lavender #C4B5FD`, `Mint #6EE7B7`, `Pink #F9A8D4`, `Coral #FB7185`, `InkDark #1E1B2E`).
  - Minimal nested grid clutter: only top-level panels use 2px ink borders; inner workbench sections and tables use clean horizontal dividers and subtle `1px` borders.
  - Optional **Always on Top** native Tauri window toggle (`window.setAlwaysOnTop`).
- **TopBar (`src/components/layout/TopBar.tsx`)**
  - Focused action bar showing only core controls directly: **VELLOZ** brand icon, Workspace switcher pill (switch / New / Delete Workspace), Yellow `+ New` dropdown (HTTP, GraphQL, WebSocket, SSE, Collection, Environment), `Import`, Dark `Vars (N)` quick inspector, and Cyan Active Environment dialog button.
  - Secondary tools grouped inside a collapsible `Menu` dropdown (`Team Sync`, `MCP Server`, `Cookies`, `Refresh Workspace`, `Dark/Light Mode`, `Settings`).
- **TabBar (`src/components/layout/TabBar.tsx`)**
  - Multi-tab workbench supporting HTTP, GraphQL, WebSocket, SSE, Collection, Runner, Environment, and MCP Server tabs.
  - Click anywhere on a tab (including the label) to navigate, dirty-state dot indicator, close button, and slim non-overlapping horizontal scrollbar.
  - **Drag-to-reorder tabs** with live dashed drop placeholders.
  - **Right-click context menu**: Duplicate Tab (auto-saves copy directly into parent collection/folder), Save, Close, Close Others, Close All.
- **Sidebar & Collection Tree (`src/components/sidebar/Sidebar.tsx`, `src/components/sidebar/CollectionTree.tsx`)**
  - Left icon rail with **minimum 1 sidebar menu always active** (`Collections`, `Environments`, `Mocks`, `History`, `MCP`) — clicking the active rail icon never collapses the sidebar to 0 active views.
  - **Persistent expanded tree state**: expanded collections (`expandedCols`) and nested folders (`expandedFolders`) are persisted in `WorkbenchSession` per workspace, surviving sidebar tab switches, workspace switches, and app restarts.
  - Live filter/search box, Collapse All button, and quick create actions.
  - **Multi-select & Multi-item drag-to-reorder** for folders and requests with visual drop placeholders.
  - Context menus for creating folders/requests, renaming, duplicating, running collections/folders, exporting Postman JSON, and deleting.
- **Console Drawer & Keyboard Shortcuts (`src/components/layout/ConsoleDrawer.tsx`, `src/hooks/useShortcuts.ts`)**
  - Expandable bottom console drawer displaying network logs, script `console.*` output, level badges, and log count.
  - Keyboard shortcuts: `Cmd/Ctrl+Enter` (Send), `Cmd/Ctrl+S` (Save), `Cmd/Ctrl+T` (New Tab), `Cmd/Ctrl+I` (Import).
- **Dialogs & Modals (`src/components/modals/`)**
  - Direct **Switch Active Environment** dialog (quick environment switching + edit shortcut).
  - Workspace Create / Delete (with optional remote team workspace delete) dialogs.
  - Save Request to Collection picker, Import modal, Code Snippet generator modal, Cookies Manager modal, Variables quick inspector, Team Sync & Git Folder modal, Settings modal (General, Request Defaults, AI Provider, OTA Updates), Conflict Resolution modal, and Postbot AI Drawer.

---

## 3. Protocols & Request Workbench

- **HTTP Workbench (`src/components/workbench/HttpWorkbench.tsx`, `crates/velloz-core/src/httpclient/engine.rs`)**
  - Methods: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`, `OPTIONS` via single-border comic dropdown.
  - URL bar with live `{{variable}}` highlighting, non-focus-stealing autocomplete popover, query parameter synchronization, Send / Cancel action, compact Save icon button, and Send `More Actions` dropdown (Code Snippet, Postbot AI, Save as Example).
  - **Params / Headers / URL-Encoded / Form-Data Tables (`src/components/shared/KeyValueTable.tsx`)**:
    - Enable/disable checkboxes, key/value/description inputs, drag-to-reorder rows with dashed drop placeholders, Bulk Edit mode, native Tauri file picker for `formdata` file rows, secret masking for environment variables.
    - **HTTP Header Templates & Autocomplete (`src/lib/httpHeaders.ts`)**: 30+ standard & API HTTP headers grouped by category (`AUTH`, `CONT`, `CACH`, `CLNT`, `CORS`, `API`) with default values, descriptions, key filtering, and header value suggestions.
  - **Authentication (`src/components/workbench/AuthTab.tsx`, `crates/velloz-core/src/httpclient/oauth2.rs`)**:
    - Inherit from parent (Folder/Collection), None, Bearer Token, Basic Auth, API Key (Header or Query), and OAuth 2.0 (`client_credentials`, `password`, `authorization_code` with one-click token fetch).
  - **Request Body Modes**:
    - `none`, `raw` (`json`, `xml`, `html`, `text`, `javascript`), `urlencoded`, `formdata` (text & file uploads), `binary` (local file), and `graphql`.
    - **JSON Beautify & Minify (`src/lib/jsonFormat.ts`)**: Formats and minifies JSON while preserving exact key order and quoted/unquoted `{{variable}}` placeholders.
    - CodeMirror 6 editor with `{{variable}}` highlighting and autocomplete extensions.
  - **Per-Request Settings**: Timeout, Follow Redirects, Max Redirects, Verify SSL, Proxy URL, Cookie Jar toggle.
- **GraphQL Workbench (`src/components/workbench/GraphQLWorkbench.tsx`, `crates/velloz-core/src/httpclient/graphql.rs`)**
  - Dedicated Query & Variables JSON editors, Operation Name support, and live **GraphQL Schema Introspection Explorer** (Queries, Mutations, Subscriptions, Types).
- **WebSocket Client (`src/components/workbench/WebSocketWorkbench.tsx`, `crates/velloz-core/src/realtime/ws.rs`)**
  - Persistent WS connections (`tokio-tungstenite`) with custom headers, variable interpolation, SSL toggle, text/binary frame sending, and live event stream (`open`, `sent`, `received`, `error`, `close`).
- **Server-Sent Events (SSE) Client (`src/components/workbench/SSEWorkbench.tsx`, `crates/velloz-core/src/realtime/sse.rs`)**
  - Live SSE stream subscriber with custom headers, variable interpolation, event name/ID/data capture, and disconnect controls.

---

## 4. Response Inspection, CodeGen & Scripting

- **Response Pane (`src/components/workbench/ResponsePane.tsx`)**
  - Status code badge, duration, response size, and detailed phase timing breakdown (`DNS`, `TCP`, `TLS`, `TTFB`, `Content Download`, `Total`).
  - Tabs: **Body** (Pretty with Beautify JSON / Raw), **Headers**, **Cookies**, **Tests** (pass/fail summary & assertion details), and **Visualizer** (sandboxed iframe preview).
  - Copy body, Save response to file (text or base64 binary via Tauri Save Dialog), and Save as Collection Example (for docs & mock servers).
- **Code Snippet Generator (`crates/velloz-core/src/codegen/mod.rs`)**
  - Generates ready-to-run snippets with resolved variables and auth for **7 targets**: `curl`, `go`, `js-fetch`, `nodejs-axios`, `python`, `powershell`, `dart` (plus optional `rust-reqwest`).
- **JavaScript Scripting Engine (`crates/velloz-core/src/scripting/runtime.rs`)**
  - Sandboxed Rust-embedded JS runtime (`rquickjs` / `boa_engine`) for **Pre-request** and **Test** scripts at Collection, Folder, and Request levels.
  - Postman-compatible APIs:
    - `pm.environment`, `pm.globals`, `pm.collectionVariables`, `pm.variables`, `pm.iterationData` (`get`, `set`, `unset`, `clear`, `replaceIn`).
    - `pm.request` (URL, method, headers `get`/`add`/`upsert`/`remove`, raw body) & `pm.info`.
    - `pm.response` (`code`, `status`, `responseTime`, `responseSize`, `headers`, `cookies`, `text()`, `json()`, `to.have.*`, `to.be.*`).
    - `pm.test(name, fn)` & `pm.expect(actual)` assertion chains + legacy `tests[name]` object.
    - `pm.visualizer.set(...)` / `clear()` HTML visualizer templates.
    - Legacy `postman.*` helpers, `console.log/info/warn/error`, `btoa`/`atob`, and `cryptoHelpers` (`sha256`, `md5`, `hmacSha256`, `hmacSha256Base64`).

---

## 5. Variables, Environments, Cookies & History

- **Variable Resolution (`crates/velloz-core/src/vars/interpolator.rs`, `src/components/shared/VarInput.tsx`)**
  - Scoped precedence: Iteration Data → Environment → Collection → Global.
  - Initial Value (shared/synced) vs Current Value (local override, sanitized on team/Git sync) + secret variable flagging.
  - **9 Dynamic Built-in Variables**: `{{$guid}}`, `{{$uuid}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, `{{$randomEmail}}`, `{{$randomUserName}}`, `{{$randomFullName}}`, `{{$randomAlphaNumeric}}`.
  - Inline `{{variable}}` highlighting, hover value/scope tooltips, and non-focus-stealing dropdown autocomplete in both single-line inputs and CodeMirror editors.
- **Cookie Jar (`crates/velloz-core/src/httpclient/cookiejar.rs`)**
  - Automatic cookie capture/attachment per domain & path with full CRUD Cookie Manager modal.
- **Request History (`crates/velloz-core/src/storage/store.rs`, `src/components/sidebar/HistoryPanel.tsx`)**
  - Per-workspace execution history storing method, URL, status, duration, body size, and full request snapshot for one-click reopen; supports delete item & clear history.

---

## 6. Collection Runner, Mock Servers & Import/Export

- **Collection Runner (`crates/velloz-core/src/runner/mod.rs`, `src/components/workbench/RunnerWorkbench.tsx`)**
  - Run entire Collections or specific Folders/request subsets sequentially with configurable iterations, inter-request delay, and CSV/JSON `iterationData`.
  - Live progress streaming (`runner:progress`), stop/cancel mid-run, pass/fail test aggregation, and persisted run history per collection.
- **Local Mock Servers (`crates/velloz-core/src/mockserver/mod.rs`, `src/components/sidebar/MocksPanel.tsx`)**
  - Spin up local `axum` HTTP mock servers bound to any Collection, serving responses matched from Saved Examples with configurable port, simulated latency (`delayMs`), `autoStart`, and live `mock:hit` traffic logs.
- **Import & Export (`crates/velloz-core/src/importer/mod.rs`)**
  - **Import**: Postman Collection v2.1 JSON, Postman Environment JSON, raw `cURL` commands (method, headers, form/urlencoded/raw data, basic auth, cookies, flags), and OpenAPI / Swagger 3.x (JSON or YAML).
  - **Export**: Postman Collection v2.1 JSON and Postman Environment JSON.

---

## 7. AI Assistant (Postbot) & Embedded MCP Server

- **AI Assistant / Postbot (`crates/velloz-core/src/ai/assistant.rs`, `src/components/modals/PostbotDrawer.tsx`)**
  - Providers: built-in offline **Smart Local** analyzer (zero API key required) plus optional **Gemini**, **OpenAI**, and **Ollama** LLM backends.
  - 5 Actions: `fix_response`, `visualize`, `write_tests`, `debug`, and `explore`.
  - Returns structured diagnostics, generated scripts/visualizers, suggested sibling endpoints, and one-click actionable `AIRequestPatch` mutations.
- **Embedded MCP Server (`crates/velloz-core/src/mcpserver/`, `crates/velloz-mcp/src/main.rs`)**
  - Transports: Embedded HTTP (`/mcp`), SSE (`/sse`), and standalone `stdio` binary (`velloz-mcp`).
  - Security & controls: Configurable port, optional Bearer Auth Token, workspace scoping, Read-Only mode, dynamic per-request collection tools toggle, and live `mcp:call` traffic log.
  - **16 Built-in MCP Tools**: `velloz_list_workspaces`, `velloz_list_collections`, `velloz_get_collection`, `velloz_get_request`, `velloz_list_environments`, `velloz_send_request`, `velloz_run_collection`, `velloz_create_collection`, `velloz_update_collection`, `velloz_delete_collection`, `velloz_create_folder`, `velloz_upsert_request`, `velloz_delete_request`, `velloz_save_environment`, `velloz_import_openapi`, `velloz_import_curl` (plus `resources/list` & `resources/read` and optional auto-generated tools for collection requests).

---

## 8. Team Collaboration, Git Folder Sync & OTA Updates

- **Workspace Collaboration Modes (`crates/velloz-core/src/teamsync/coordinator.rs`)**
  - Supports `personal`, `team`, `git`, and `hybrid` modes.
  - **Self-Hosted Team Server (`crates/velloz-core/src/teamserver/`, `crates/velloz-server/src/main.rs`)**: Run embedded directly inside Velloz (with LAN URL discovery) or standalone; JWT/token auth, user registration/login, invite codes (`VZ-XXXX-XXXX`), RBAC (`owner`, `editor`, `viewer`), member access management, live WebSocket presence (`team:presence`), and optimistic revision locking with 409 conflict resolution modal.
  - **Firebase Backend (`crates/velloz-core/src/firebase/`)**: Alternative cloud sync via Firebase Auth + Realtime Database streaming with downloadable security rules.
  - **Git Folder Sync (`crates/velloz-core/src/gitfolder/`)**: Link any workspace to a local repository `.velloz` folder with bidirectional file sync, `notify` file watcher, and secret sanitization (current values stay local).
- **Local Storage & Persistence (`crates/velloz-core/src/storage/`)**
  - Local JSON file store inside OS app data directory for workspaces, collections, environments, globals, cookies, history, mock configs, run summaries, MCP settings, app settings, and per-workspace `WorkbenchSession` (tabs, active tab, active sidebar view, expanded collections & folders).
- **OTA Self-Updater (`crates/velloz-core/src/ota/mod.rs` + `tauri-plugin-updater`)**
  - Checks GitHub Releases or a custom JSON manifest URL; supports prerelease opt-in, SHA-256 / Ed25519 signature verification, streaming download progress (`ota:progress`), cancellation, atomic install, and app restart.

---

## 9. Planned Test & Verification Suites

- **Rust Unit & Integration Tests (`cargo test --workspace`)**:
  - `velloz-core::ai`, `velloz-core::firebase`, `velloz-core::gitfolder`, `velloz-core::httpclient`, `velloz-core::importer`, `velloz-core::mcpserver`, `velloz-core::mockserver`, `velloz-core::ota`, `velloz-core::realtime`, `velloz-core::runner`, `velloz-core::scripting`, `velloz-core::storage`, `velloz-core::teamserver`, `velloz-core::vars`.
- **Frontend Unit & Component Tests (`vitest` + `@testing-library/react`)**:
  - TabBar reorder/context menu, Sidebar min-1 active menu & persisted expanded tree, KeyValueTable drag-to-reorder & header templates, VarInput highlighting/autocomplete, JSON Beautify/Minify with `{{variables}}`.
- **Desktop End-to-End Verification**:
  - `cargo check --workspace`, `cargo clippy --workspace`, `tsc --noEmit`, `vite build`, and `tauri build`.
