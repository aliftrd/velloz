import { useState } from "react";
import { RefreshCw, X } from "lucide-react";
import { checkOtaUpdate, type OtaUpdateInfo } from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

export function SettingsModal() {
  const {
    settingsModalOpen,
    setSettingsModalOpen,
    theme,
    toggleTheme,
    alwaysOnTop,
    toggleAlwaysOnTop,
  } = useWorkbenchStore();

  const [githubRepo, setGithubRepo] = useState("velloz/velloz");
  const [manifestUrl, setManifestUrl] = useState("");
  const [otaInfo, setOtaInfo] = useState<OtaUpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);

  if (!settingsModalOpen) return null;

  const handleCheckUpdate = async () => {
    setChecking(true);
    try {
      setOtaInfo(await checkOtaUpdate(githubRepo, manifestUrl));
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
      <div className="vz-panel flex w-full max-w-lg flex-col gap-4 rounded-md p-4 text-xs">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-black uppercase">Settings &amp; OTA Updates</h2>
          <button type="button" onClick={() => setSettingsModalOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <section className="space-y-2 border-b border-[var(--vz-divider)] pb-3">
          <h3 className="font-black uppercase">Appearance &amp; Window</h3>
          <div className="flex items-center justify-between">
            <span>Theme: {theme === "light" ? "Light Manga" : "Dark Ink"}</span>
            <button
              type="button"
              onClick={toggleTheme}
              className="vz-btn rounded bg-[#FDE047] px-2.5 py-1 font-black text-[#111111]"
            >
              Switch Theme
            </button>
          </div>
          <label className="flex items-center gap-2 font-bold">
            <input type="checkbox" checked={alwaysOnTop} onChange={toggleAlwaysOnTop} />
            Always on Top (floating desktop window)
          </label>
        </section>

        <section className="space-y-2">
          <h3 className="font-black uppercase">OTA Self-Updater (v1.0.0)</h3>
          <input
            value={githubRepo}
            onChange={(e) => setGithubRepo(e.target.value)}
            placeholder="GitHub owner/repo"
            className="w-full rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 font-mono"
          />
          <input
            value={manifestUrl}
            onChange={(e) => setManifestUrl(e.target.value)}
            placeholder="Optional custom JSON manifest URL"
            className="w-full rounded border border-[var(--vz-divider)] bg-transparent px-2 py-1 font-mono"
          />
          <button
            type="button"
            disabled={checking}
            onClick={handleCheckUpdate}
            className="vz-btn flex items-center gap-1.5 rounded bg-[#5CE1E6] px-3 py-1.5 font-black text-[#111111]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {checking ? "Checking..." : "Check for Updates"}
          </button>
          {otaInfo && (
            <div className="rounded border border-[var(--vz-divider)] p-2">
              <div className="font-bold">
                Current: v{otaInfo.currentVersion} · Latest: v{otaInfo.latestVersion}
              </div>
              <div className="text-[var(--vz-muted)]">{otaInfo.message}</div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
