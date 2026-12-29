import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  FolderOpen,
  GitBranch,
  RefreshCw,
  Trash2,
  Unlink,
  X,
} from "lucide-react";
import {
  gitSyncAbortPull,
  gitSyncDisconnect,
  gitSyncPull,
  gitSyncPush,
  gitSyncResolveConflicts,
  gitSyncSetup,
  gitSyncStatus,
  pickDirectoryPath,
  type GitConflictChoice,
  type GitConflictItem,
  type GitPendingDeletion,
  type GitSyncStatus,
} from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";

function formatSyncTime(iso?: string | null): string {
  if (!iso) return "Belum pernah";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export function GitSyncModal() {
  const {
    gitSyncModalOpen,
    setGitSyncModalOpen,
    activeWorkspaceId,
    hydrateFromBackend,
    showToast,
  } = useWorkbenchStore();

  const [status, setStatus] = useState<GitSyncStatus | null>(null);
  const [repoUrl, setRepoUrl] = useState("");
  const [localPath, setLocalPath] = useState("");
  const [busy, setBusy] = useState<"setup" | "refresh" | "pull" | "push" | "resolve" | "abort" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<GitConflictItem[]>([]);
  const [choices, setChoices] = useState<Record<string, GitConflictChoice>>({});
  const [pendingDeletions, setPendingDeletions] = useState<GitPendingDeletion[]>([]);

  const refreshStatus = useCallback(
    async (fetchRemote: boolean) => {
      setBusy("refresh");
      setError(null);
      try {
        const next = await gitSyncStatus(activeWorkspaceId, fetchRemote);
        setStatus(next);
        setConflicts(next.conflicts);
        if (next.conflicts.length === 0) setChoices({});
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(null);
      }
    },
    [activeWorkspaceId],
  );

  useEffect(() => {
    if (!gitSyncModalOpen) return;
    setError(null);
    setNotice(null);
    setPendingDeletions([]);
    void refreshStatus(true);
  }, [gitSyncModalOpen, refreshStatus]);

  useEffect(() => {
    if (!gitSyncModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) setGitSyncModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [gitSyncModalOpen, busy, setGitSyncModalOpen]);

  if (!gitSyncModalOpen) return null;

  const handleBrowseFolder = async () => {
    const picked = await pickDirectoryPath();
    if (picked) setLocalPath(picked);
  };

  const handleSetup = async () => {
    setBusy("setup");
    setError(null);
    setNotice(null);
    try {
      const next = await gitSyncSetup(activeWorkspaceId, repoUrl, localPath);
      setStatus(next);
      setRepoUrl("");
      setLocalPath("");
      setNotice("Repo Git terhubung. Klik Pull untuk mengambil data tim atau Push untuk mengirim.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async () => {
    setError(null);
    setNotice(null);
    try {
      await gitSyncDisconnect(activeWorkspaceId);
      setStatus({
        configured: false,
        aheadCommits: 0,
        behindCommits: 0,
        unexportedChanges: 0,
        pendingPushCount: 0,
        pendingPullCount: 0,
        pendingImport: false,
        mergeInProgress: false,
        conflicts: [],
      });
      setConflicts([]);
      setChoices({});
      setPendingDeletions([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handlePull = async (confirmDeletions = false) => {
    setBusy("pull");
    setError(null);
    setNotice(null);
    try {
      const res = await gitSyncPull(activeWorkspaceId, confirmDeletions);
      if (res.status === "conflicts") {
        setConflicts(res.conflicts);
        setChoices({});
        setPendingDeletions([]);
        setNotice(res.message);
      } else if (res.status === "confirm_deletions") {
        setPendingDeletions(res.pendingDeletions);
        setConflicts([]);
        setNotice(res.message);
      } else {
        setConflicts([]);
        setChoices({});
        setPendingDeletions([]);
        setNotice(res.message);
        showToast(res.message, "success");
        await hydrateFromBackend();
      }
      setStatus(await gitSyncStatus(activeWorkspaceId, false));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      try {
        setStatus(await gitSyncStatus(activeWorkspaceId, false));
      } catch {
        // keep error visible
      }
    } finally {
      setBusy(null);
    }
  };

  const handleResolveConflicts = async (confirmDeletions = false) => {
    setBusy("resolve");
    setError(null);
    setNotice(null);
    try {
      const res = await gitSyncResolveConflicts(activeWorkspaceId, choices, confirmDeletions);
      if (res.status === "confirm_deletions") {
        setPendingDeletions(res.pendingDeletions);
        setConflicts([]);
        setNotice(res.message);
      } else {
        setConflicts([]);
        setChoices({});
        setPendingDeletions([]);
        setNotice(res.message);
        showToast(res.message, "success");
        await hydrateFromBackend();
      }
      setStatus(await gitSyncStatus(activeWorkspaceId, false));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleAbortPull = async () => {
    setBusy("abort");
    setError(null);
    setNotice(null);
    try {
      await gitSyncAbortPull(activeWorkspaceId);
      setConflicts([]);
      setChoices({});
      setPendingDeletions([]);
      setNotice("Pull dibatalkan. Data lokal tetap utuh tanpa conflict marker.");
      setStatus(await gitSyncStatus(activeWorkspaceId, false));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handlePush = async () => {
    setBusy("push");
    setError(null);
    setNotice(null);
    try {
      const res = await gitSyncPush(activeWorkspaceId);
      setNotice(res.message);
      showToast(res.message, "success");
      setStatus(await gitSyncStatus(activeWorkspaceId, false));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      try {
        setStatus(await gitSyncStatus(activeWorkspaceId, false));
      } catch {
        // keep error visible
      }
    } finally {
      setBusy(null);
    }
  };

  const allConflictsChosen =
    conflicts.length > 0 && conflicts.every((c) => choices[c.path] === "ours" || choices[c.path] === "theirs");
  const pushDisabled =
    Boolean(busy) || Boolean(status?.pendingImport) || Boolean(status?.mergeInProgress) || conflicts.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy) setGitSyncModalOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="gitsync-title"
        onClick={(e) => e.stopPropagation()}
        className="vz-modal flex max-h-[85vh] w-full max-w-[680px] flex-col overflow-hidden rounded-3xl text-xs"
      >
        <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              <GitBranch className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 id="gitsync-title" className="text-base font-bold text-[var(--vz-text-primary)]">
                Git Sync (TOML)
              </h2>
              <p className="text-[11px] text-[var(--vz-text-muted)]">
                Berbagi collection &amp; environment lewat repo Git. Secret dan current value tetap
                lokal.
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close Git Sync"
            disabled={Boolean(busy)}
            onClick={() => setGitSyncModalOpen(false)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)] disabled:opacity-50"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-5">
          {!status?.configured ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="gitsync-repo-url"
                  className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]"
                >
                  URL Repo Git (Clone Baru)
                </label>
                <input
                  id="gitsync-repo-url"
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/org/team-api.git atau git@github.com:org/team-api.git"
                  className="h-9 w-full rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="gitsync-local-path"
                  className="text-[11px] font-semibold uppercase tracking-wide text-[var(--vz-text-muted)]"
                >
                  Atau Pilih Folder Repo Yang Sudah Di-Clone
                </label>
                <div className="flex gap-2">
                  <input
                    id="gitsync-local-path"
                    value={localPath}
                    onChange={(e) => setLocalPath(e.target.value)}
                    placeholder="/path/to/cloned-repo"
                    className="h-9 min-w-0 flex-1 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:border-[var(--vz-primary-brand)]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleBrowseFolder()}
                    className="vz-btn-pill inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold"
                  >
                    <FolderOpen className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Browse
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={Boolean(busy) || (!repoUrl.trim() && !localPath.trim())}
                onClick={() => void handleSetup()}
                className="vz-btn-primary inline-flex h-9 w-fit items-center gap-2 rounded-xl px-4 text-xs font-semibold disabled:opacity-50"
              >
                <GitBranch className="h-3.5 w-3.5" strokeWidth={1.75} />
                {busy === "setup" ? "Menghubungkan..." : "Hubungkan Repo"}
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-mono text-xs font-semibold text-[var(--vz-text-primary)]">
                      {status.repoUrl || status.repoPath}
                    </span>
                    {status.branch && (
                      <span className="rounded-lg bg-[var(--vz-primary-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--vz-primary)]">
                        {status.branch}
                      </span>
                    )}
                  </div>
                  <div className="truncate font-mono text-[11px] text-[var(--vz-text-muted)]">
                    {status.repoPath}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void refreshStatus(true)}
                    title="Refresh status remote"
                    className="vz-btn-pill inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11px] font-semibold disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${busy === "refresh" ? "animate-spin" : ""}`}
                      strokeWidth={1.75}
                    />
                    Refresh
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void handleDisconnect()}
                    title="Putuskan repo"
                    className="vz-btn-pill inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-[11px] font-semibold disabled:opacity-50"
                  >
                    <Unlink className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Putuskan
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3">
                  <div className="text-[11px] font-semibold text-[var(--vz-text-muted)]">
                    Belum di-pull
                  </div>
                  <div
                    data-testid="gitsync-pending-pull"
                    className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--vz-text-primary)]"
                  >
                    {status.pendingPullCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3">
                  <div className="text-[11px] font-semibold text-[var(--vz-text-muted)]">
                    Belum di-push
                  </div>
                  <div
                    data-testid="gitsync-pending-push"
                    className="mt-0.5 font-mono text-lg font-bold tabular-nums text-[var(--vz-text-primary)]"
                  >
                    {status.pendingPushCount}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3">
                  <div className="text-[11px] font-semibold text-[var(--vz-text-muted)]">
                    Terakhir sync
                  </div>
                  <div
                    data-testid="gitsync-last-sync"
                    className="mt-1 truncate text-xs font-semibold text-[var(--vz-text-primary)]"
                  >
                    {formatSyncTime(status.lastSyncedAt)}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void handlePull(false)}
                  className="vz-btn-primary inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:opacity-50"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {busy === "pull" ? "Pulling..." : "Pull"}
                </button>
                <button
                  type="button"
                  disabled={pushDisabled}
                  onClick={() => void handlePush()}
                  className="vz-btn-pill inline-flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <ArrowUpFromLine className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {busy === "push" ? "Pushing..." : "Push"}
                </button>
                {status.pendingImport && conflicts.length === 0 && pendingDeletions.length === 0 && (
                  <span className="text-[11px] font-semibold text-[var(--vz-warning-fg)]">
                    Hasil Pull belum selesai di-import. Klik Pull untuk menyelesaikan sebelum Push.
                  </span>
                )}
              </div>

              {status.warning && (
                <div
                  role="status"
                  className="rounded-xl px-3 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--vz-warning-bg)",
                    color: "var(--vz-warning-fg)",
                  }}
                >
                  {status.warning}
                </div>
              )}

              {conflicts.length > 0 && (
                <div
                  aria-label="Konflik Merge"
                  className="flex flex-col gap-2.5 rounded-2xl border border-[var(--vz-warning-fg)]/30 bg-[var(--vz-surface-subtle)] p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-[var(--vz-warning-fg)]">
                      <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
                      <span>Konflik Ditemukan ({conflicts.length})</span>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void handleAbortPull()}
                      className="vz-btn-pill h-8 rounded-xl px-3 text-xs font-semibold"
                    >
                      Batalkan Pull
                    </button>
                  </div>

                  <div className="flex flex-col gap-2.5">
                    {conflicts.map((item) => {
                      const picked = choices[item.path];
                      return (
                        <div
                          key={item.path}
                          className="flex flex-col gap-2 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate font-bold text-[var(--vz-text-primary)]">
                                {item.itemName}
                              </div>
                              <div className="truncate font-mono text-[11px] text-[var(--vz-text-muted)]">
                                {item.itemKind} · {item.path}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setChoices((prev) => ({ ...prev, [item.path]: "ours" }))
                                }
                                className={`h-8 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                                  picked === "ours"
                                    ? "border-[var(--vz-primary-brand)] bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                                    : "border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)]"
                                }`}
                              >
                                Punya Saya
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setChoices((prev) => ({ ...prev, [item.path]: "theirs" }))
                                }
                                className={`h-8 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                                  picked === "theirs"
                                    ? "border-[var(--vz-primary-brand)] bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                                    : "border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)]"
                                }`}
                              >
                                Punya Tim
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                            <div className="flex flex-col gap-1">
                              <span className="text-[10px] font-semibold uppercase text-[var(--vz-text-muted)]">
                                Punya Saya
                              </span>
                              <pre className="max-h-28 overflow-auto rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2 font-mono text-[10px] text-[var(--vz-text-secondary)]">
                                {item.oursPreview || "(dihapus di versi lokal)"}
                              </pre>
                            </div>
                            <div className="flex flex-col gap-1">
                              <span className="text-[10px] font-semibold uppercase text-[var(--vz-text-muted)]">
                                Punya Tim
                              </span>
                              <pre className="max-h-28 overflow-auto rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-2 font-mono text-[10px] text-[var(--vz-text-secondary)]">
                                {item.theirsPreview || "(dihapus di versi tim)"}
                              </pre>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={Boolean(busy) || !allConflictsChosen}
                      onClick={() => void handleResolveConflicts(false)}
                      className="vz-btn-primary h-9 rounded-xl px-4 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {busy === "resolve" ? "Menyelesaikan..." : "Terapkan Resolusi"}
                    </button>
                  </div>
                </div>
              )}

              {pendingDeletions.length > 0 && (
                <div
                  aria-label="Konfirmasi Penghapusan"
                  className="flex flex-col gap-2.5 rounded-2xl border border-[var(--vz-danger-fg)]/30 bg-[var(--vz-surface-subtle)] p-3.5"
                >
                  <div className="flex items-center gap-2 font-bold text-[var(--vz-danger-fg)]">
                    <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                    <span>Konfirmasi Hapus Data Lokal ({pendingDeletions.length})</span>
                  </div>
                  <p className="text-xs text-[var(--vz-text-secondary)]">
                    Item hasil sync berikut sudah dihapus di repo tim dan akan dihapus dari
                    workspace lokal Anda:
                  </p>
                  <ul className="max-h-36 space-y-1 overflow-y-auto rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-2.5 font-mono text-[11px]">
                    {pendingDeletions.map((item) => (
                      <li key={`${item.kind}-${item.id}`} className="flex items-center gap-2">
                        <span className="rounded bg-[var(--vz-danger-bg)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--vz-danger-fg)]">
                          {item.kind}
                        </span>
                        <span className="font-semibold text-[var(--vz-text-primary)]">
                          {item.name}
                        </span>
                        {item.parentName && (
                          <span className="text-[var(--vz-text-muted)]">({item.parentName})</span>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => setPendingDeletions([])}
                      className="vz-btn-pill h-8 rounded-xl px-3 text-xs font-semibold"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void handlePull(true)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
                      style={{
                        backgroundColor: "var(--vz-danger-bg)",
                        color: "var(--vz-danger-fg)",
                      }}
                    >
                      Konfirmasi Hapus &amp; Import
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {notice && (
            <div
              role="status"
              className="rounded-xl px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: "var(--vz-info-bg)",
                color: "var(--vz-info-fg)",
              }}
            >
              {notice}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-xl px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: "var(--vz-danger-bg)",
                color: "var(--vz-danger-fg)",
              }}
            >
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
