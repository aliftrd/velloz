# Velloz — Local API Studio

Velloz is a fast, local-first desktop API client for macOS, Windows, and Linux. Build, test, mock, and automate HTTP, GraphQL, WebSocket, and Server-Sent Events (SSE) requests with all data stored locally on your machine.

## Installation

Download the latest release for your platform from the [Releases](https://github.com/aliftrd/velloz/releases) page:

- **macOS (Apple Silicon & Intel):** Open the `.dmg` file and drag **Velloz** into **Applications**.
- **Windows:** Run the `.exe` or `.msi` installer.
- **Linux (Debian / Ubuntu):** Install the `.deb` package:
  ```bash
  sudo dpkg -i velloz_*.deb
  ```

## Getting Started

1. Launch **Velloz** — all features work locally right away without an account or login.
2. Click **+ New** (or press `Cmd+N` / `Ctrl+N`) to open a request tab, enter a URL, and click **Send** (`Cmd+Enter` / `Ctrl+Enter`).

## Features

### Workspaces & Collections
- Switch between workspaces or create new ones from the top-left workspace selector.
- Organize endpoints inside **Collections** and nested **Folders**.
- Drag and drop requests or folders to reorder them.
- Press `Cmd+S` / `Ctrl+S` (or click the Save button) to save modified tabs back to their collection.

### Request Workbench
- **HTTP:** Query params, headers, authentication (Inherit, Bearer, Basic, API Key, OAuth 2.0), body modes (JSON, form-urlencoded, multipart, raw, binary), pre-request & test scripts, request docs, and per-request timeout/SSL/HTTP version settings.
- **GraphQL:** Query and variables editor with schema introspection.
- **WebSocket & SSE:** Connect to live streams, send messages, and inspect incoming events in real time.
- **Code Snippets:** Click the code icon in the URL bar to generate ready-to-use snippets for your active request.

### Environments & Variables
- Manage **Environments** and **Globals** from the left rail or click the active environment pill in the top bar (`Cmd+E` / `Ctrl+E`) to switch or quick-edit variables.
- Reference variables anywhere in URLs, headers, auth, or bodies using `{{variable_name}}`.
- Mark sensitive entries as **Secret** to mask their values in the UI and strip them on export.

### Import & Export
- **Import (`Cmd+I` / `Ctrl+I`):** Import cURL commands, Velloz / collection & environment JSON, or OpenAPI 3.0 specifications.
- **Export:** Open a collection's menu and choose **Export** to save as **Postman v2.1** or **OpenAPI 3.0 (JSON)**. Secret values and `currentValue` fields are automatically omitted while `{{var}}` references are preserved.

### Team Sync with Git (Setup for New Members)
Share collections and environments across your team using human-readable TOML files in any Git repository (GitHub, GitLab, Bitbucket, or an internal Git server)—no Velloz server or account required.

1. **Prerequisites:** Install Git and make sure your Git credentials (SSH key or Git credential helper) already work for your team's repository.
2. **Connect once per laptop:** Click **Git Sync** in the top bar, then either:
   - Paste the team Git repository URL (HTTPS or SSH) and click **Hubungkan Repo**, or
   - Choose an already-cloned local folder via **Browse**.
3. **Pull team changes:** Click **Pull** to commit your local sync changes, fetch & merge from remote, and import into Velloz. Pull never pushes to remote.
   - If two teammates edited the same request, pick **Punya Saya** or **Punya Tim** per item, or click **Batalkan Pull**.
   - If synced items were deleted by the team, Velloz lists them and asks for confirmation before deleting locally. Local-only collections are never deleted.
4. **Push your changes:** Click **Push** to export sanitized TOML files, commit, and push to remote. If the remote has newer commits, Velloz stops and asks you to **Pull dulu**.
5. **Secrets stay on your laptop:** Secret variables, `current_value`, auth credentials, sensitive headers/params/form values, and saved `examples` are never written to Git, and are preserved locally on Pull. Variable references like `{{token}}` stay intact.

### Flows
- Open **Flows** from the left rail to chain multiple saved requests visually on a canvas.
- Connect nodes, pass extracted response values to downstream steps, and run multi-step API sequences with live status feedback.

### Mock Servers
- Open **Mocks** from the left rail to start local HTTP mock servers backed by your collections.
- Inspect incoming requests in real time with pause and clear controls.

### Collection Runner
- Open **Runner** from the left rail to run an entire collection sequentially with configurable iterations, delays, and assertion pass/fail results.

### Cookies, History & MCP Server
- **Cookie Jar:** View, add, or clear cookies sent automatically with requests.
- **History:** Browse and reopen past requests from the **History** view.
- **MCP Server:** Start the built-in local MCP server from the **MCP Server** view to expose your workspace collections to compatible AI tools.

### Updates
- Open **Settings → OTA Updates** and click **Check for Updates**. When a new version is available, click **Update & Restart** to download, verify, install, and relaunch directly inside the app.

## Keyboard Shortcuts

| Action | macOS | Windows / Linux |
| --- | --- | --- |
| Send active request | `Cmd + Enter` | `Ctrl + Enter` |
| Save request or environment | `Cmd + S` | `Ctrl + S` |
| Collapse / expand sidebar | `Cmd + B` | `Ctrl + B` |
| Open Command Palette | `Cmd + K` | `Ctrl + K` |
| Switch / quick-edit environment | `Cmd + E` | `Ctrl + E` |
| New HTTP tab | `Cmd + T` / `Cmd + N` | `Ctrl + T` / `Ctrl + N` |
| Close active tab | `Cmd + W` | `Ctrl + W` |
| Import dialog | `Cmd + I` | `Ctrl + I` |

## Local Storage & Privacy

All workspaces, collections, environments, cookies, history, flows, and mock configurations are stored locally as JSON files inside your operating system's application data directory. Secret values never leave your device on export.
