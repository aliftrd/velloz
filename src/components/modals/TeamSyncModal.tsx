import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  GitBranch,
  RefreshCw,
  Server,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  exportWorkspaceGitFolder,
  firebaseCreateTeam,
  firebaseJoinTeam,
  importWorkspaceGitFolder,
  teamCreateInvite,
  teamDisconnect,
  teamGetStatus,
  teamJoin,
  teamListInvites,
  teamListMembers,
  teamResolveConflict,
  teamRevokeInvite,
  teamRevokeMember,
  teamSetupOwner,
  teamSyncNow,
} from "../../lib/tauri";
import { useWorkbenchStore } from "../../store/useWorkbenchStore";
import type { TeamInviteSummary, TeamMemberSummary, TeamSyncConflict } from "../../types/velloz";

function summarizePayload(deleted: boolean, payload?: Record<string, unknown> | null): string {
  if (deleted) return "(deleted)";
  if (!payload) return "(empty)";
  const name = typeof payload.name === "string" ? payload.name : "";
  const method = typeof payload.method === "string" ? payload.method : "";
  const url = typeof payload.url === "string" ? payload.url : "";
  return [method, name, url].filter(Boolean).join(" · ") || JSON.stringify(payload).slice(0, 80);
}

export function TeamSyncModal() {
  const {
    teamModalOpen,
    setTeamModalOpen,
    activeWorkspaceId,
    teamStatus,
    setTeamStatus,
    authUser,
    hydrateFromBackend,
    addConsoleLog,
    showToast,
  } = useWorkbenchStore();

  const [fbMode, setFbMode] = useState<"join" | "create">("join");
  const [fbInviteCode, setFbInviteCode] = useState("");
  const [fbWorkspaceName, setFbWorkspaceName] = useState("Team Workspace");

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [serverMode, setServerMode] = useState<"join" | "setup">("join");
  const [serverUrl, setServerUrl] = useState("http://127.0.0.1:3746");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [workspaceName, setWorkspaceName] = useState("Team Workspace");

  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [inviteDays, setInviteDays] = useState(7);
  const [lastCreatedCode, setLastCreatedCode] = useState<string | null>(null);
  const [invites, setInvites] = useState<TeamInviteSummary[]>([]);
  const [members, setMembers] = useState<TeamMemberSummary[]>([]);
  const [repoRoot, setRepoRoot] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const st = await teamGetStatus(activeWorkspaceId);
      setTeamStatus(st);
      if (st.serverUrl && st.provider !== "firebase") setServerUrl(st.serverUrl);
      if (st.remoteWorkspaceId || st.serverUrl) {
        const mems = await teamListMembers(activeWorkspaceId).catch(() => []);
        setMembers(mems);
        if (st.role === "owner" && st.provider !== "firebase") {
          const invs = await teamListInvites(activeWorkspaceId).catch(() => []);
          setInvites(invs);
        }
      }
    } catch {
      // keep existing UI state if offline
    }
  }, [activeWorkspaceId, setTeamStatus]);

  useEffect(() => {
    if (!teamModalOpen) return;
    setError(null);
    if (!name && authUser?.name) setName(authUser.name);
    void refreshAll();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTeamModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [teamModalOpen, setTeamModalOpen, refreshAll, authUser?.name, name]);

  if (!teamModalOpen) return null;

  const connected = Boolean(teamStatus?.remoteWorkspaceId || teamStatus?.serverUrl);
  const isOwner = teamStatus?.role === "owner";
  const isFirebase = teamStatus?.provider === "firebase";

  const handleFirebaseSubmit = async () => {
    setError(null);
    setBusy(true);
    try {
      const st =
        fbMode === "create"
          ? await firebaseCreateTeam(activeWorkspaceId, fbWorkspaceName)
          : await firebaseJoinTeam(activeWorkspaceId, fbInviteCode);
      setTeamStatus(st);
      setFbInviteCode("");
      await hydrateFromBackend();
      await refreshAll();
      showToast(fbMode === "create" ? "Team workspace created" : "Joined team workspace", "success");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleServerConnect = async () => {
    setError(null);
    setBusy(true);
    try {
      const displayName = name.trim() || authUser?.name || "Member";
      const st =
        serverMode === "setup"
          ? await teamSetupOwner(activeWorkspaceId, serverUrl, code, displayName, workspaceName)
          : await teamJoin(activeWorkspaceId, serverUrl, code, displayName);
      setTeamStatus(st);
      setCode("");
      await refreshAll();
      showToast(serverMode === "setup" ? "Owner initialized" : "Joined team", "success");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async () => {
    setError(null);
    setBusy(true);
    try {
      const st = await teamSyncNow(activeWorkspaceId);
      setTeamStatus(st);
      await hydrateFromBackend();
      showToast("Sync complete", "success");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    const st = await teamDisconnect(activeWorkspaceId);
    setTeamStatus(st);
    setInvites([]);
    setMembers([]);
    setLastCreatedCode(null);
    showToast("Disconnected from team sync", "info");
  };

  const handleCreateInvite = async () => {
    setError(null);
    try {
      const res = await teamCreateInvite(activeWorkspaceId, inviteRole, inviteDays);
      setLastCreatedCode(res.code);
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleResolve = async (conflict: TeamSyncConflict, choice: "local" | "server") => {
    setError(null);
    setBusy(true);
    try {
      const st = await teamResolveConflict(
        activeWorkspaceId,
        conflict.itemType,
        conflict.itemId,
        choice,
      );
      setTeamStatus(st);
      await hydrateFromBackend();
      showToast(choice === "local" ? "Kept local version" : "Applied server version", "success");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const statusColor =
    teamStatus?.status === "connected"
      ? { backgroundColor: "var(--vz-success-bg)", color: "var(--vz-success-fg)" }
      : teamStatus?.status === "connecting" || teamStatus?.status === "reconnecting"
        ? { backgroundColor: "#fef3c7", color: "#b45309" }
        : teamStatus?.status === "unauthorized"
          ? { backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }
          : { backgroundColor: "var(--vz-surface)", color: "var(--vz-text-muted)" };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Team Sync and Git Folder"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setTeamModalOpen(false);
      }}
    >
      <div className="vz-modal flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-[20px]">
        <div className="flex items-center justify-between border-b border-[var(--vz-border-card)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              <Users className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="text-[15px] font-bold text-[var(--vz-text-primary)]">
                Team Collaboration
              </h2>
              <p className="text-xs text-[var(--vz-text-muted)]">
                Real-time Firebase RTDB sync (secrets stay local)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={statusColor}>
              {teamStatus?.status ?? "offline"}
              {teamStatus && teamStatus.outboxCount > 0 ? ` · ${teamStatus.outboxCount} queued` : ""}
            </span>
            <button
              type="button"
              aria-label="Close team sync dialog"
              onClick={() => setTeamModalOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--vz-text-muted)] hover:bg-[var(--vz-surface-subtle)] hover:text-[var(--vz-text-primary)]"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-4 overflow-y-auto p-6 text-xs">
          {error && (
            <div
              className="rounded-xl px-3.5 py-2.5 font-medium"
              style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
            >
              {error}
            </div>
          )}

          {teamStatus && teamStatus.conflicts.length > 0 && (
            <section className="rounded-2xl border border-amber-400 bg-amber-50/70 p-4 dark:bg-amber-950/30">
              <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-amber-800 dark:text-amber-200">
                <AlertTriangle className="h-4 w-4" strokeWidth={1.75} />
                Sync Conflicts ({teamStatus.conflicts.length})
              </h3>
              <div className="flex flex-col gap-2">
                {teamStatus.conflicts.map((c) => (
                  <div
                    key={`${c.itemType}:${c.itemId}`}
                    className="rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-3"
                  >
                    <div className="mb-1.5 flex items-center justify-between font-mono text-[11px]">
                      <span className="font-semibold text-[var(--vz-text-primary)]">
                        {c.itemType}: {c.itemId}
                      </span>
                      <span className="text-[var(--vz-text-muted)]">
                        base r{c.clientBaseRevision} vs server r{c.serverRevision}
                      </span>
                    </div>
                    <div className="mb-2 grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-lg bg-[var(--vz-surface-subtle)] p-2">
                        <div className="font-semibold text-[var(--vz-text-secondary)]">Your version</div>
                        <div className="truncate font-mono">
                          {summarizePayload(c.localDeleted, c.localPayload)}
                        </div>
                      </div>
                      <div className="rounded-lg bg-[var(--vz-surface-subtle)] p-2">
                        <div className="font-semibold text-[var(--vz-text-secondary)]">Server version</div>
                        <div className="truncate font-mono">
                          {summarizePayload(c.serverDeleted, c.serverPayload)}
                        </div>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResolve(c, "server")}
                        className="vz-btn-pill h-8 px-3 text-xs"
                      >
                        Use Server
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResolve(c, "local")}
                        className="vz-btn-primary h-8 rounded-full px-3 text-xs"
                      >
                        Keep Mine
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {!connected ? (
            <section className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 text-[13px] font-bold text-[var(--vz-text-primary)]">
                  <Cloud className="h-4 w-4 text-[var(--vz-primary)]" strokeWidth={1.75} />
                  Firebase Realtime Sync
                </h3>
                <span className="text-[11px] text-[var(--vz-text-muted)]">
                  Uses your signed-in Google account
                </span>
              </div>
              <div className="mb-3 flex gap-1 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-1">
                {(["join", "create"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setFbMode(m)}
                    className={`h-8 flex-1 rounded-lg text-xs font-semibold ${
                      fbMode === m
                        ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                        : "text-[var(--vz-text-secondary)]"
                    }`}
                  >
                    {m === "join" ? "Join with Invite Code" : "Create Team Workspace"}
                  </button>
                ))}
              </div>

              {fbMode === "join" ? (
                <div className="flex gap-2">
                  <input
                    value={fbInviteCode}
                    onChange={(e) => setFbInviteCode(e.target.value)}
                    placeholder="Invite code (VZ-XXXX-XXXX)"
                    aria-label="Firebase invite code"
                    className="h-9 flex-1 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3.5 font-mono text-xs uppercase text-[var(--vz-text-primary)] outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy || !fbInviteCode.trim()}
                    onClick={() => void handleFirebaseSubmit()}
                    className="vz-btn-primary h-9 rounded-full px-4 text-xs disabled:opacity-50"
                  >
                    Join Team
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    value={fbWorkspaceName}
                    onChange={(e) => setFbWorkspaceName(e.target.value)}
                    placeholder="Team Workspace name"
                    aria-label="Firebase workspace name"
                    className="h-9 flex-1 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3.5 text-xs text-[var(--vz-text-primary)] outline-none"
                  />
                  <button
                    type="button"
                    disabled={busy || !fbWorkspaceName.trim()}
                    onClick={() => void handleFirebaseSubmit()}
                    className="vz-btn-primary h-9 rounded-full px-4 text-xs disabled:opacity-50"
                  >
                    Create Team
                  </button>
                </div>
              )}
            </section>
          ) : (
            <>
              <section className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-bold text-[var(--vz-text-primary)]">
                      {teamStatus?.remoteWorkspaceName ?? "Team Workspace"}
                    </div>
                    <div className="font-mono text-[11px] text-[var(--vz-text-muted)]">
                      {isFirebase ? "Firebase RTDB" : teamStatus?.serverUrl} ·{" "}
                      {teamStatus?.memberName} ({teamStatus?.role})
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSync()}
                      className="vz-btn-pill inline-flex h-8 items-center gap-1.5 px-3 text-xs"
                    >
                      <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Sync Now
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnect()}
                      className="h-8 rounded-full px-3 text-xs font-semibold"
                      style={{ backgroundColor: "var(--vz-danger-bg)", color: "var(--vz-danger-fg)" }}
                    >
                      Disconnect
                    </button>
                  </div>
                </div>
                {teamStatus?.inviteCode && (
                  <div className="mt-3 flex items-center justify-between rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 py-2 font-mono">
                    <span className="text-[11px] text-[var(--vz-text-muted)]">
                      Invite Code:{" "}
                      <strong className="text-[var(--vz-text-primary)]">
                        {teamStatus.inviteCode}
                      </strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(teamStatus.inviteCode ?? "");
                        showToast("Invite code copied", "info");
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--vz-primary)]"
                    >
                      <Copy className="h-3 w-3" strokeWidth={1.75} /> Copy
                    </button>
                  </div>
                )}
              </section>

              {isOwner && (
                <section className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
                  <h3 className="mb-2.5 text-[13px] font-bold text-[var(--vz-text-primary)]">
                    Invites
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as "editor" | "viewer")}
                      aria-label="Invite role"
                      className="h-8 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3 text-xs"
                    >
                      <option value="editor">Editor</option>
                      <option value="viewer">Viewer</option>
                    </select>
                    {!isFirebase && (
                      <>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={inviteDays}
                          onChange={(e) => setInviteDays(Number(e.target.value) || 7)}
                          aria-label="Invite expiration days"
                          className="h-8 w-20 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3 font-mono text-xs"
                        />
                        <span className="text-[var(--vz-text-muted)]">days</span>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleCreateInvite()}
                      className="vz-btn-primary h-8 rounded-full px-3.5 text-xs"
                    >
                      Create Invite
                    </button>
                  </div>
                  {lastCreatedCode && (
                    <div className="mt-2.5 flex items-center justify-between rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 py-2 font-mono">
                      <span className="font-bold text-[var(--vz-text-primary)]">{lastCreatedCode}</span>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(lastCreatedCode);
                          showToast("Invite code copied", "info");
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--vz-primary)]"
                      >
                        <Copy className="h-3 w-3" strokeWidth={1.75} /> Copy
                      </button>
                    </div>
                  )}
                  {invites.length > 0 && (
                    <div className="mt-3 flex flex-col gap-1.5">
                      {invites.map((inv) => (
                        <div
                          key={inv.id}
                          className="flex items-center justify-between rounded-xl bg-[var(--vz-surface)] px-3 py-1.5"
                        >
                          <span className="font-mono text-[11px]">
                            {inv.role} · {inv.status} · exp {inv.expiresAt.slice(0, 10)}
                          </span>
                          {inv.status === "active" && (
                            <button
                              type="button"
                              onClick={async () => {
                                await teamRevokeInvite(activeWorkspaceId, inv.id);
                                await refreshAll();
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--vz-danger-fg)]"
                            >
                              <Trash2 className="h-3 w-3" strokeWidth={1.75} /> Revoke
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              <section className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
                <h3 className="mb-2.5 text-[13px] font-bold text-[var(--vz-text-primary)]">
                  Members ({members.length})
                </h3>
                <div className="flex flex-col gap-1.5">
                  {members.map((m) => (
                    <div
                      key={m.id}
                      className="flex items-center justify-between rounded-xl bg-[var(--vz-surface)] px-3 py-1.5"
                    >
                      <span>
                        <strong>{m.name}</strong>{" "}
                        <span className="font-mono text-[11px] text-[var(--vz-text-muted)]">
                          ({m.role}){m.revokedAt ? " · revoked" : ""}
                        </span>
                      </span>
                      {isOwner && !m.revokedAt && m.id !== teamStatus?.memberId && (
                        <button
                          type="button"
                          onClick={async () => {
                            await teamRevokeMember(activeWorkspaceId, m.id);
                            await refreshAll();
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--vz-danger-fg)]"
                        >
                          <Trash2 className="h-3 w-3" strokeWidth={1.75} /> Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          <div className="border-t border-[var(--vz-border-card)] pt-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
            >
              {showAdvanced ? (
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              Self-Hosted Server &amp; Git Folder (.velloz)
            </button>

            {showAdvanced && (
              <div className="mt-3 flex flex-col gap-3">
                {!connected && (
                  <section className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
                    <h3 className="mb-2.5 flex items-center gap-1.5 text-[13px] font-bold text-[var(--vz-text-primary)]">
                      <Server className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                      Self-Hosted velloz-server (LAN)
                    </h3>
                    <div className="mb-3 flex gap-1 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-1">
                      {(["join", "setup"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setServerMode(m)}
                          className={`h-8 flex-1 rounded-lg text-xs font-semibold ${
                            serverMode === m
                              ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                              : "text-[var(--vz-text-secondary)]"
                          }`}
                        >
                          {m === "join" ? "Join Server" : "First-Run Owner Setup"}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        value={serverUrl}
                        onChange={(e) => setServerUrl(e.target.value)}
                        placeholder="http://192.168.1.10:3746"
                        aria-label="Team server URL"
                        className="h-9 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none sm:col-span-2"
                      />
                      <input
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        placeholder={serverMode === "setup" ? "Setup code (VZ-XXXX-XXXX)" : "Invite code (VZ-XXXX-XXXX)"}
                        aria-label="Invite or setup code"
                        className="h-9 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3.5 font-mono text-xs uppercase text-[var(--vz-text-primary)] outline-none"
                      />
                      <input
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your display name"
                        aria-label="Your display name"
                        className="h-9 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3.5 text-xs text-[var(--vz-text-primary)] outline-none"
                      />
                      {serverMode === "setup" && (
                        <input
                          value={workspaceName}
                          onChange={(e) => setWorkspaceName(e.target.value)}
                          placeholder="Team Workspace name"
                          aria-label="Team workspace name"
                          className="h-9 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3.5 text-xs text-[var(--vz-text-primary)] outline-none sm:col-span-2"
                        />
                      )}
                    </div>
                    <div className="mt-3 flex justify-end">
                      <button
                        type="button"
                        disabled={busy || !serverUrl.trim() || !code.trim()}
                        onClick={() => void handleServerConnect()}
                        className="vz-btn-primary h-9 rounded-full px-4 text-xs disabled:opacity-50"
                      >
                        {serverMode === "setup" ? "Initialize Owner" : "Join Server"}
                      </button>
                    </div>
                  </section>
                )}

                <section className="rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4">
                  <h3 className="mb-2.5 flex items-center gap-1.5 text-[13px] font-bold text-[var(--vz-text-primary)]">
                    <GitBranch className="h-3.5 w-3.5 text-[var(--vz-primary)]" strokeWidth={1.75} />
                    Git Folder (.velloz) Bidirectional Sync
                  </h3>
                  <div className="flex gap-2">
                    <input
                      value={repoRoot}
                      onChange={(e) => setRepoRoot(e.target.value)}
                      placeholder="/path/to/git/repo"
                      className="h-9 flex-1 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!repoRoot.trim()) return;
                        await exportWorkspaceGitFolder(activeWorkspaceId, repoRoot);
                        addConsoleLog("info", `Exported sanitized .velloz folder to ${repoRoot}`);
                      }}
                      className="vz-btn-pill h-9 px-3.5 text-xs"
                    >
                      Export
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!repoRoot.trim()) return;
                        try {
                          const [c, e] = await importWorkspaceGitFolder(activeWorkspaceId, repoRoot);
                          await hydrateFromBackend();
                          addConsoleLog("info", `Imported ${c} collections and ${e} environments from .velloz`);
                        } catch (err) {
                          setError(err instanceof Error ? err.message : String(err));
                        }
                      }}
                      className="vz-btn-primary h-9 rounded-full px-3.5 text-xs"
                    >
                      Import
                    </button>
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end border-t border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-6 py-3.5">
          <button
            type="button"
            onClick={() => setTeamModalOpen(false)}
            className="vz-btn-pill h-9 px-4 text-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
