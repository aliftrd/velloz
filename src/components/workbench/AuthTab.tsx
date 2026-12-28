import { useState } from "react";
import {
  Eye,
  EyeOff,
  FolderKey,
  KeyRound,
  Lock,
  Shield,
  ShieldOff,
  UserCheck,
} from "lucide-react";
import type { AuthConfig } from "../../types/velloz";
import { VarInput } from "../shared/VarInput";

interface AuthTabProps {
  auth: AuthConfig;
  onChange: (auth: AuthConfig) => void;
  compact?: boolean;
}

const AUTH_OPTIONS: {
  id: AuthConfig["type"];
  label: string;
  desc: string;
  icon: typeof KeyRound;
}[] = [
  { id: "inherit", label: "Inherit", desc: "Use collection/folder auth", icon: FolderKey },
  { id: "none", label: "No Auth", desc: "Send without auth header", icon: ShieldOff },
  { id: "bearer", label: "Bearer Token", desc: "Authorization: Bearer ...", icon: Shield },
  { id: "basic", label: "Basic Auth", desc: "Username & password", icon: UserCheck },
  { id: "apikey", label: "API Key", desc: "Header or query param", icon: KeyRound },
  { id: "oauth2", label: "OAuth 2.0", desc: "Token exchange flow", icon: Lock },
];

const FIELD_INPUT_CLS =
  "h-9 w-full rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 font-mono text-xs text-[var(--vz-text-primary)] placeholder:text-[var(--vz-text-muted)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--vz-primary-brand)] focus:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]";

const VAR_FIELD_WRAP_CLS =
  "flex h-9 w-full items-center rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 transition-[border-color,box-shadow] duration-150 focus-within:border-[var(--vz-primary-brand)] focus-within:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]";

export function AuthTab({ auth, onChange, compact = false }: AuthTabProps) {
  const [showSecret, setShowSecret] = useState(false);

  const switchType = (next: AuthConfig["type"]) => {
    setShowSecret(false);
    switch (next) {
      case "inherit":
        onChange({ type: "inherit" });
        break;
      case "none":
        onChange({ type: "none" });
        break;
      case "bearer":
        onChange({ type: "bearer", token: "" });
        break;
      case "basic":
        onChange({ type: "basic", username: "", password: "" });
        break;
      case "apikey":
        onChange({ type: "apikey", key: "X-API-Key", value: "", in: "header" });
        break;
      case "oauth2":
        onChange({
          type: "oauth2",
          grantType: "client_credentials",
          tokenUrl: "",
          clientId: "",
          clientSecret: "",
          accessToken: "",
        });
        break;
    }
  };

  const activeMeta = AUTH_OPTIONS.find((o) => o.id === auth.type) ?? AUTH_OPTIONS[0];
  const ActiveIcon = activeMeta.icon;

  return (
    <div
      className={
        compact
          ? "flex flex-col gap-2 text-xs"
          : "grid h-full min-h-0 grid-cols-1 gap-2.5 text-xs md:grid-cols-[200px_1fr]"
      }
    >
      {/* Left: Auth Type Selector List */}
      <div
        role="listbox"
        aria-label="Authentication type"
        className={
          compact
            ? "vz-no-scrollbar flex flex-row gap-1 overflow-x-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-1"
            : "flex flex-row gap-1 overflow-x-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-1.5 md:flex-col md:overflow-x-visible md:overflow-y-auto"
        }
      >
        {AUTH_OPTIONS.map(({ id, label, desc, icon: Icon }) => {
          const active = auth.type === id;
          return (
            <button
              key={id}
              type="button"
              role="option"
              aria-selected={active}
              onClick={() => switchType(id)}
              className={`flex shrink-0 items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors ${
                active
                  ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                  : "text-[var(--vz-text-secondary)] hover:bg-[var(--vz-surface)]/60 hover:text-[var(--vz-text-primary)]"
              }`}
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                  active
                    ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                    : "bg-[var(--vz-surface)] text-[var(--vz-text-muted)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
              </span>
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-xs font-semibold leading-tight">{label}</span>
                {!compact && (
                  <span className="hidden truncate text-[10px] font-medium text-[var(--vz-text-muted)] md:block">
                    {desc}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* Right: Auth Details Card */}
      <div
        className={
          compact
            ? "flex flex-col gap-3 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3"
            : "flex min-h-0 flex-col gap-3 overflow-y-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-4"
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--vz-border-card)] pb-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]">
              <ActiveIcon className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="text-xs font-bold text-[var(--vz-text-primary)]">
                {activeMeta.label}
              </h3>
              <p className="text-[11px] text-[var(--vz-text-muted)]">{activeMeta.desc}</p>
            </div>
          </div>

          {auth.type !== "inherit" && auth.type !== "none" && (
            <span className="rounded-full bg-[var(--vz-primary-soft)] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--vz-primary)]">
              {auth.type === "bearer"
                ? "Header · Authorization"
                : auth.type === "basic"
                  ? "Header · Basic"
                  : auth.type === "apikey"
                    ? `${auth.in === "query" ? "Query" : "Header"} · ${auth.key || "Key"}`
                    : "OAuth 2.0 · Bearer"}
            </span>
          )}
        </div>

        {auth.type === "inherit" && (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 py-6 text-center">
            <p className="text-xs font-semibold text-[var(--vz-text-secondary)]">
              Inheriting authentication from parent
            </p>
            <p className="max-w-sm text-[11px] leading-relaxed text-[var(--vz-text-muted)]">
              This request uses the authorization configured on its enclosing folder or collection.
              Choose a specific type on the left to override it.
            </p>
          </div>
        )}

        {auth.type === "none" && (
          <div className="flex flex-1 flex-col items-center justify-center gap-1.5 py-6 text-center">
            <p className="text-xs font-semibold text-[var(--vz-text-secondary)]">
              No authorization header will be attached
            </p>
            <p className="max-w-sm text-[11px] leading-relaxed text-[var(--vz-text-muted)]">
              Useful for public endpoints, health checks, or login routes where credentials live in
              the request body.
            </p>
          </div>
        )}

        {auth.type === "bearer" && (
          <div className="flex max-w-xl flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                  Token
                </label>
                <span className="font-mono text-[10px] text-[var(--vz-text-muted)]">
                  Supports {"{{variable}}"}
                </span>
              </div>
              <div className={VAR_FIELD_WRAP_CLS}>
                <VarInput
                  ariaLabel="Bearer token"
                  value={auth.token}
                  onChange={(val) => onChange({ type: "bearer", token: val })}
                  placeholder="Enter token or {{token}}"
                  className="!text-xs"
                />
              </div>
            </div>
            <div className="rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)] px-3 py-2 font-mono text-[11px] text-[var(--vz-text-muted)]">
              <span className="font-semibold text-[var(--vz-text-secondary)]">Authorization:</span>{" "}
              Bearer{" "}
              <span className="text-[var(--vz-primary)]">
                {auth.token.trim() || "<token>"}
              </span>
            </div>
          </div>
        )}

        {auth.type === "basic" && (
          <div className="grid max-w-xl grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                Username
              </label>
              <div className={VAR_FIELD_WRAP_CLS}>
                <VarInput
                  ariaLabel="Basic auth username"
                  value={auth.username}
                  onChange={(val) => onChange({ ...auth, username: val })}
                  placeholder="Username or {{user}}"
                  className="!text-xs"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                Password
              </label>
              <div className="relative flex items-center">
                <input
                  type={showSecret ? "text" : "password"}
                  aria-label="Basic auth password"
                  value={auth.password}
                  onChange={(e) => onChange({ ...auth, password: e.target.value })}
                  placeholder="Password"
                  className={`${FIELD_INPUT_CLS} pr-9`}
                />
                <button
                  type="button"
                  aria-label={showSecret ? "Hide password" : "Show password"}
                  onClick={() => setShowSecret((v) => !v)}
                  className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:text-[var(--vz-primary)]"
                >
                  {showSecret ? (
                    <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>
            <p className="col-span-full text-[11px] text-[var(--vz-text-muted)]">
              Encoded automatically as Base64 in the{" "}
              <code className="font-mono text-[var(--vz-text-secondary)]">
                Authorization: Basic
              </code>{" "}
              header.
            </p>
          </div>
        )}

        {auth.type === "apikey" && (
          <div className="flex max-w-xl flex-col gap-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                  Key
                </label>
                <input
                  value={auth.key}
                  onChange={(e) => onChange({ ...auth, key: e.target.value })}
                  placeholder="X-API-Key"
                  className={FIELD_INPUT_CLS}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                  Value
                </label>
                <div className={VAR_FIELD_WRAP_CLS}>
                  <VarInput
                    ariaLabel="API key value"
                    value={auth.value}
                    onChange={(val) => onChange({ ...auth, value: val })}
                    placeholder="Value or {{api_key}}"
                    className="!text-xs"
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                Add to
              </span>
              <div className="inline-flex w-fit items-center gap-1 rounded-full border border-[var(--vz-border-card)] bg-[var(--vz-surface)] p-0.5">
                {(
                  [
                    ["header", "Header"],
                    ["query", "Query Param"],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    aria-pressed={auth.in === val}
                    onClick={() => onChange({ ...auth, in: val })}
                    className={`rounded-full px-3.5 py-1 text-[11px] font-semibold transition-colors ${
                      auth.in === val
                        ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                        : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {auth.type === "oauth2" && (
          <div className="grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="col-span-full flex flex-col gap-1.5">
              <label className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                Access Token URL
              </label>
              <div className={VAR_FIELD_WRAP_CLS}>
                <VarInput
                  ariaLabel="Access Token URL"
                  value={auth.tokenUrl}
                  onChange={(val) => onChange({ ...auth, tokenUrl: val })}
                  placeholder="https://{{auth_host}}/oauth/token"
                  className="!text-xs"
                />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                Client ID
              </label>
              <input
                value={auth.clientId}
                onChange={(e) => onChange({ ...auth, clientId: e.target.value })}
                placeholder="Client ID"
                className={FIELD_INPUT_CLS}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                Client Secret
              </label>
              <div className="relative flex items-center">
                <input
                  type={showSecret ? "text" : "password"}
                  value={auth.clientSecret ?? ""}
                  onChange={(e) => onChange({ ...auth, clientSecret: e.target.value })}
                  placeholder="Client Secret"
                  className={`${FIELD_INPUT_CLS} pr-9`}
                />
                <button
                  type="button"
                  aria-label={showSecret ? "Hide client secret" : "Show client secret"}
                  onClick={() => setShowSecret((v) => !v)}
                  className="absolute right-2 inline-flex h-6 w-6 items-center justify-center rounded-lg text-[var(--vz-text-muted)] hover:text-[var(--vz-primary)]"
                >
                  {showSecret ? (
                    <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
              </div>
            </div>
            <div className="col-span-full flex flex-col gap-1.5">
              <label className="text-[11px] font-semibold text-[var(--vz-text-secondary)]">
                Current Access Token
              </label>
              <div className={VAR_FIELD_WRAP_CLS}>
                <VarInput
                  ariaLabel="Current Access Token"
                  value={auth.accessToken ?? ""}
                  onChange={(val) => onChange({ ...auth, accessToken: val })}
                  placeholder="Paste access token or {{oauth_token}}"
                  className="!text-xs"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
