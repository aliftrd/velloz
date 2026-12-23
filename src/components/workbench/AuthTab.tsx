import type { AuthConfig } from "../../types/velloz";
import { VarInput } from "../shared/VarInput";

interface AuthTabProps {
  auth: AuthConfig;
  onChange: (auth: AuthConfig) => void;
}

export function AuthTab({ auth, onChange }: AuthTabProps) {
  const switchType = (next: AuthConfig["type"]) => {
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

  return (
    <div className="flex max-w-xl flex-col gap-3 text-xs">
      <div className="flex items-center gap-3">
        <span className="font-semibold text-[var(--vz-text-secondary)]">Auth Type</span>
        <select
          aria-label="Authentication type"
          value={auth.type}
          onChange={(e) => switchType(e.target.value as AuthConfig["type"])}
          className="h-9 rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3.5 font-semibold text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
        >
          <option value="inherit">Inherit from parent</option>
          <option value="none">No Auth</option>
          <option value="bearer">Bearer Token</option>
          <option value="basic">Basic Auth</option>
          <option value="apikey">API Key</option>
          <option value="oauth2">OAuth 2.0</option>
        </select>
      </div>

      {auth.type === "bearer" && (
        <div className="flex h-10 items-center rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 focus-within:border-[var(--vz-primary-brand)]">
          <VarInput
            ariaLabel="Bearer token"
            value={auth.token}
            onChange={(val) => onChange({ type: "bearer", token: val })}
            placeholder="Bearer token or {{token}}"
            className="!text-xs"
          />
        </div>
      )}

      {auth.type === "basic" && (
        <div className="grid grid-cols-2 gap-2.5">
          <input
            value={auth.username}
            onChange={(e) => onChange({ ...auth, username: e.target.value })}
            placeholder="Username"
            className="h-10 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
          />
          <input
            type="password"
            value={auth.password}
            onChange={(e) => onChange({ ...auth, password: e.target.value })}
            placeholder="Password"
            className="h-10 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
          />
        </div>
      )}

      {auth.type === "apikey" && (
        <div className="grid grid-cols-3 gap-2.5">
          <input
            value={auth.key}
            onChange={(e) => onChange({ ...auth, key: e.target.value })}
            placeholder="Key"
            className="h-10 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none"
          />
          <div className="flex h-10 items-center rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 focus-within:border-[var(--vz-primary-brand)]">
            <VarInput
              ariaLabel="API key value"
              value={auth.value}
              onChange={(val) => onChange({ ...auth, value: val })}
              placeholder="Value or {{api_key}}"
              className="!text-xs"
            />
          </div>
          <select
            value={auth.in}
            onChange={(e) => onChange({ ...auth, in: e.target.value as "header" | "query" })}
            className="h-10 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs font-semibold text-[var(--vz-text-primary)] outline-none"
          >
            <option value="header">Header</option>
            <option value="query">Query Param</option>
          </select>
        </div>
      )}

      {auth.type === "oauth2" && (
        <div className="grid grid-cols-2 gap-2.5">
          <input
            value={auth.tokenUrl}
            onChange={(e) => onChange({ ...auth, tokenUrl: e.target.value })}
            placeholder="Access Token URL"
            className="col-span-2 h-10 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none"
          />
          <input
            value={auth.clientId}
            onChange={(e) => onChange({ ...auth, clientId: e.target.value })}
            placeholder="Client ID"
            className="h-10 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs text-[var(--vz-text-primary)] outline-none"
          />
          <input
            type="password"
            value={auth.clientSecret ?? ""}
            onChange={(e) => onChange({ ...auth, clientSecret: e.target.value })}
            placeholder="Client Secret"
            className="h-10 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 text-xs text-[var(--vz-text-primary)] outline-none"
          />
          <input
            value={auth.accessToken ?? ""}
            onChange={(e) => onChange({ ...auth, accessToken: e.target.value })}
            placeholder="Current Access Token"
            className="col-span-2 h-10 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none"
          />
        </div>
      )}
    </div>
  );
}
