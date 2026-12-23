import type { AuthConfig } from "../../types/velloz";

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
      <label className="flex items-center gap-2 font-bold">
        <span>Type:</span>
        <select
          value={auth.type}
          onChange={(e) => switchType(e.target.value as AuthConfig["type"])}
          className="rounded border border-[var(--vz-ink)] bg-[var(--vz-panel)] px-2 py-1"
        >
          <option value="inherit">Inherit from parent</option>
          <option value="none">No Auth</option>
          <option value="bearer">Bearer Token</option>
          <option value="basic">Basic Auth</option>
          <option value="apikey">API Key</option>
          <option value="oauth2">OAuth 2.0</option>
        </select>
      </label>

      {auth.type === "bearer" && (
        <input
          value={auth.token}
          onChange={(e) => onChange({ type: "bearer", token: e.target.value })}
          placeholder="Bearer token or {{token}}"
          className="rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 font-mono outline-none focus:border-[var(--vz-ink)]"
        />
      )}

      {auth.type === "basic" && (
        <div className="grid grid-cols-2 gap-2">
          <input
            value={auth.username}
            onChange={(e) => onChange({ ...auth, username: e.target.value })}
            placeholder="Username"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 outline-none focus:border-[var(--vz-ink)]"
          />
          <input
            type="password"
            value={auth.password}
            onChange={(e) => onChange({ ...auth, password: e.target.value })}
            placeholder="Password"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 outline-none focus:border-[var(--vz-ink)]"
          />
        </div>
      )}

      {auth.type === "apikey" && (
        <div className="grid grid-cols-3 gap-2">
          <input
            value={auth.key}
            onChange={(e) => onChange({ ...auth, key: e.target.value })}
            placeholder="Key"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 outline-none"
          />
          <input
            value={auth.value}
            onChange={(e) => onChange({ ...auth, value: e.target.value })}
            placeholder="Value"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 outline-none"
          />
          <select
            value={auth.in}
            onChange={(e) => onChange({ ...auth, in: e.target.value as "header" | "query" })}
            className="rounded border border-[var(--vz-divider)] bg-[var(--vz-panel)] px-2 py-1"
          >
            <option value="header">Header</option>
            <option value="query">Query Param</option>
          </select>
        </div>
      )}

      {auth.type === "oauth2" && (
        <div className="grid grid-cols-2 gap-2">
          <input
            value={auth.tokenUrl}
            onChange={(e) => onChange({ ...auth, tokenUrl: e.target.value })}
            placeholder="Access Token URL"
            className="col-span-2 rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 outline-none"
          />
          <input
            value={auth.clientId}
            onChange={(e) => onChange({ ...auth, clientId: e.target.value })}
            placeholder="Client ID"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 outline-none"
          />
          <input
            type="password"
            value={auth.clientSecret ?? ""}
            onChange={(e) => onChange({ ...auth, clientSecret: e.target.value })}
            placeholder="Client Secret"
            className="rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 outline-none"
          />
          <input
            value={auth.accessToken ?? ""}
            onChange={(e) => onChange({ ...auth, accessToken: e.target.value })}
            placeholder="Current Access Token"
            className="col-span-2 rounded border border-[var(--vz-divider)] bg-transparent px-2.5 py-1.5 font-mono outline-none"
          />
        </div>
      )}
    </div>
  );
}
