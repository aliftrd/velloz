import { useEffect, useState } from "react";
import {
  Download,
  Globe,
  HardDrive,
  Keyboard,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sliders,
  X,
} from "lucide-react";
import {
  checkOtaUpdate,
  installOtaUpdate,
  listenEvent,
  type OtaProgressEvent,
  type OtaUpdateInfo,
} from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import { TAURI_EVENTS } from "../../types/velloz";

type SettingsSection = "general" | "network" | "certificates" | "shortcuts" | "storage" | "updates";

export function SettingsModal() {
  const {
    settingsModalOpen,
    setSettingsModalOpen,
    theme,
    toggleTheme,
    alwaysOnTop,
    toggleAlwaysOnTop,
    defaults,
    updateDefaults,
    resetDefaults,
    addConsoleLog,
  } = useWorkbenchStore();

  const [section, setSection] = useState<SettingsSection>("general");
  const [otaInfo, setOtaInfo] = useState<OtaUpdateInfo | null>(null);
  const [otaProgress, setOtaProgress] = useState<OtaProgressEvent | null>(null);
  const [otaError, setOtaError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (!settingsModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !installing) setSettingsModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [settingsModalOpen, installing, setSettingsModalOpen]);

  useEffect(() => {
    if (!settingsModalOpen) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    void listenEvent<OtaProgressEvent>(TAURI_EVENTS.OTA_PROGRESS, (ev) => {
      if (active) setOtaProgress(ev);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [settingsModalOpen]);

  if (!settingsModalOpen) return null;

  const handleCheckUpdate = async () => {
    setChecking(true);
    setOtaError(null);
    setOtaProgress(null);
    try {
      setOtaInfo(await checkOtaUpdate());
    } catch (err) {
      setOtaError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  const handleInstallUpdate = async () => {
    setInstalling(true);
    setOtaError(null);
    setOtaProgress({
      stage: "checking",
      downloadedBytes: 0,
      totalBytes: null,
      message: "Preparing in-app update...",
    });
    try {
      await installOtaUpdate();
    } catch (err) {
      setOtaError(err instanceof Error ? err.message : String(err));
      setOtaProgress(null);
      setInstalling(false);
    }
  };

  const downloadPercent =
    otaProgress?.totalBytes && otaProgress.totalBytes > 0
      ? Math.min(100, Math.round((otaProgress.downloadedBytes / otaProgress.totalBytes) * 100))
      : null;

  const navItems: { id: SettingsSection; label: string; icon: typeof Sliders }[] = [
    { id: "general", label: "General", icon: Sliders },
    { id: "network", label: "Network & Proxy", icon: Globe },
    { id: "certificates", label: "Certificates", icon: ShieldCheck },
    { id: "shortcuts", label: "Shortcuts", icon: Keyboard },
    { id: "storage", label: "Local Storage", icon: HardDrive },
    { id: "updates", label: "OTA Updates", icon: RefreshCw },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
      onClick={() => setSettingsModalOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(e) => e.stopPropagation()}
        className="vz-modal flex w-full max-w-[680px] flex-col overflow-hidden rounded-3xl text-xs"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] px-6 py-4">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-[var(--vz-primary)]" strokeWidth={1.75} />
            <h2 id="settings-title" className="text-lg font-bold text-[var(--vz-text-primary)]">
              Workspace Settings
            </h2>
          </div>
          <button
            type="button"
            aria-label="Close settings"
            onClick={() => setSettingsModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        {/* Left Nav + Right Form */}
        <div className="grid min-h-[380px] grid-cols-[190px_1fr]">
          <nav
            aria-label="Settings Categories"
            className="flex flex-col gap-1 border-r border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3"
          >
            {navItems.map(({ id, label, icon: Icon }) => {
              const active = section === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSection(id)}
                  className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition-colors ${
                    active
                      ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                      : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)] hover:text-[var(--vz-text-primary)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex flex-col justify-between gap-4 p-5">
            <div className="flex flex-col gap-4">
              {section === "general" && (
                <>
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex flex-col">
                      <span className="font-semibold text-[var(--vz-text-primary)]">
                        Request Timeout (ms)
                      </span>
                      <span className="text-[var(--vz-text-muted)]">
                        Abort idle requests after threshold
                      </span>
                    </div>
                    <input
                      type="number"
                      aria-label="Request Timeout in milliseconds"
                      value={defaults.timeoutMs}
                      onChange={(e) => updateDefaults({ timeoutMs: Number(e.target.value) })}
                      className="h-9 w-28 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-right font-mono tabular-nums text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
                    />
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-4 border-t border-[var(--vz-border-card)] pt-3">
                    <div className="flex flex-col">
                      <span className="font-semibold text-[var(--vz-text-primary)]">
                        SSL Certificate Verification
                      </span>
                      <span className="text-[var(--vz-text-muted)]">
                        Verify TLS certificates on HTTPS requests
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={defaults.verifySsl}
                      onChange={(e) => updateDefaults({ verifySsl: e.target.checked })}
                      className="h-4 w-4 rounded accent-[var(--vz-primary)]"
                    />
                  </label>

                  <label className="flex cursor-pointer items-center justify-between gap-4 border-t border-[var(--vz-border-card)] pt-3">
                    <div className="flex flex-col">
                      <span className="font-semibold text-[var(--vz-text-primary)]">
                        Follow HTTP Redirects
                      </span>
                      <span className="text-[var(--vz-text-muted)]">
                        Automatically follow 3xx responses
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={defaults.followRedirects}
                      onChange={(e) => updateDefaults({ followRedirects: e.target.checked })}
                      className="h-4 w-4 rounded accent-[var(--vz-primary)]"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-4 border-t border-[var(--vz-border-card)] pt-3">
                    <div className="flex flex-col">
                      <span className="font-semibold text-[var(--vz-text-primary)]">
                        Color Theme
                      </span>
                      <span className="text-[var(--vz-text-muted)]">
                        Current: {theme === "light" ? "Light Airy" : "Dark Slate Navy"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={toggleTheme}
                      className="vz-btn-pill h-8 rounded-xl px-3 text-xs font-semibold"
                    >
                      Switch to {theme === "light" ? "Dark" : "Light"}
                    </button>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-4 border-t border-[var(--vz-border-card)] pt-3">
                    <div className="flex flex-col">
                      <span className="font-semibold text-[var(--vz-text-primary)]">
                        Always on Top
                      </span>
                      <span className="text-[var(--vz-text-muted)]">
                        Float Velloz above reference windows
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={alwaysOnTop}
                      onChange={toggleAlwaysOnTop}
                      className="h-4 w-4 rounded accent-[var(--vz-primary)]"
                    />
                  </label>
                </>
              )}

              {section === "network" && (
                <div className="flex flex-col gap-2">
                  <label className="font-semibold text-[var(--vz-text-primary)]">
                    Default HTTP/HTTPS Proxy URL
                  </label>
                  <input
                    value={defaults.proxyUrl}
                    onChange={(e) => updateDefaults({ proxyUrl: e.target.value })}
                    placeholder="http://127.0.0.1:8888"
                    className="h-10 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none"
                  />
                </div>
              )}

              {section === "certificates" && (
                <p className="text-[var(--vz-text-secondary)]">
                  TLS verification uses rustls system roots by default. Disable SSL Certificate
                  Verification in General settings for local self-signed development endpoints.
                </p>
              )}

              {section === "shortcuts" && (
                <div className="flex flex-col gap-2">
                  {[
                    ["Send Active Request", "CMD + Enter / Ctrl+Enter"],
                    ["Save Request or Environment", "CMD + S / Ctrl+S"],
                    ["Toggle Sidebar", "CMD + B / Ctrl+B"],
                    ["Open Command Palette", "CMD + K / Ctrl+K"],
                    ["Switch / Quick-Edit Environment", "CMD + E / Ctrl+E"],
                    ["New HTTP Tab", "CMD + T / CMD + N"],
                    ["Import Dialog", "CMD + I / Ctrl+I"],
                  ].map(([label, keys]) => (
                    <div
                      key={label}
                      className="flex items-center justify-between rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-3 py-2"
                    >
                      <span className="font-medium text-[var(--vz-text-primary)]">{label}</span>
                      <span className="font-mono text-[11px] font-semibold text-[var(--vz-primary)]">
                        {keys}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {section === "storage" && (
                <p className="text-[var(--vz-text-secondary)]">
                  Velloz stores all workspaces, collections, environments, cookies, history, and
                  workbench sessions locally as clean JSON files inside your OS application data
                  directory. Secret Current Values never leave your machine.
                </p>
              )}

              {section === "updates" && (
                <div className="flex flex-col gap-3">
                  <p className="text-[var(--vz-text-secondary)]">
                    Check, download, verify, and install signed Velloz updates directly inside the
                    app without opening your browser.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={checking || installing}
                      onClick={() => void handleCheckUpdate()}
                      className="vz-btn-primary inline-flex h-9 w-fit items-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`}
                        strokeWidth={1.75}
                      />
                      {checking ? "Checking..." : "Check for Updates"}
                    </button>
                    {otaInfo?.available && (
                      <button
                        type="button"
                        disabled={installing || checking}
                        onClick={() => void handleInstallUpdate()}
                        className="vz-btn-primary inline-flex h-9 w-fit items-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-60"
                      >
                        <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                        {installing
                          ? "Updating..."
                          : `Update & Restart (v${otaInfo.latestVersion})`}
                      </button>
                    )}
                  </div>
                  {otaInfo && (
                    <div className="space-y-1.5 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3">
                      <div className="font-semibold text-[var(--vz-text-primary)]">
                        Current: v{otaInfo.currentVersion} · Latest: v{otaInfo.latestVersion}
                      </div>
                      <div className="text-[var(--vz-text-muted)]">{otaInfo.message}</div>
                      {otaInfo.releaseNotes && (
                        <pre className="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-2 font-sans text-[11px] text-[var(--vz-text-secondary)]">
                          {otaInfo.releaseNotes}
                        </pre>
                      )}
                    </div>
                  )}
                  {otaProgress && (
                    <div className="space-y-1.5 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--vz-text-primary)]">
                        <span>{otaProgress.message}</span>
                        {downloadPercent !== null && <span>{downloadPercent}%</span>}
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--vz-border-subtle)]">
                        <div
                          className={`h-full rounded-full bg-[var(--vz-primary)] transition-all duration-150 ${
                            downloadPercent === null ? "w-2/3 animate-pulse" : ""
                          }`}
                          style={
                            downloadPercent !== null ? { width: `${downloadPercent}%` } : undefined
                          }
                        />
                      </div>
                    </div>
                  )}
                  {otaError && (
                    <div
                      role="alert"
                      className="rounded-xl px-3 py-2 text-xs font-medium"
                      style={{
                        backgroundColor: "var(--vz-danger-bg)",
                        color: "var(--vz-danger-fg)",
                      }}
                    >
                      {otaError}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--vz-border-card)] pt-3">
              <button
                type="button"
                onClick={() => {
                  resetDefaults();
                  addConsoleLog("info", "Reset workspace settings to defaults.");
                }}
                className="vz-btn-pill h-9 rounded-xl px-4 text-xs font-semibold"
              >
                Reset Defaults
              </button>
              <button
                type="button"
                onClick={() => {
                  addConsoleLog("info", "Saved workspace settings.");
                  setSettingsModalOpen(false);
                }}
                className="vz-btn-primary h-9 rounded-xl px-5 text-xs font-semibold"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
