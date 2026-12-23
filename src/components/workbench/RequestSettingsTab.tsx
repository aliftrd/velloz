import { DEFAULT_REQUEST_SETTINGS } from "../../lib/tauri";
import type { HttpVersionSetting, RequestSettings } from "../../types/velloz";

interface WorkspaceDefaultSettings {
  timeoutMs: number;
  verifySsl: boolean;
  followRedirects: boolean;
  proxyUrl: string;
}

interface RequestSettingsTabProps {
  settings?: RequestSettings;
  workspaceDefaults: WorkspaceDefaultSettings;
  onChange: (next: RequestSettings) => void;
  onOpenWorkspaceSettings: () => void;
}

interface ToggleSwitchProps {
  id: string;
  label: string;
  checked: boolean;
  onToggle: (next: boolean) => void;
}

function ToggleSwitch({ id, label, checked, onToggle }: ToggleSwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onToggle(!checked)}
      className="inline-flex items-center gap-2.5 text-xs font-semibold"
    >
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 ${
          checked ? "bg-[var(--vz-primary)]" : "bg-[var(--vz-border-subtle)]"
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
            checked ? "translate-x-[18px]" : "translate-x-[3px]"
          }`}
        />
      </span>
      <span
        className={`w-7 text-left font-mono text-[11px] font-semibold ${
          checked ? "text-[var(--vz-text-primary)]" : "text-[var(--vz-text-muted)]"
        }`}
      >
        {checked ? "ON" : "OFF"}
      </span>
    </button>
  );
}

export function RequestSettingsTab({
  settings,
  workspaceDefaults,
  onChange,
  onOpenWorkspaceSettings,
}: RequestSettingsTabProps) {
  const effective: RequestSettings = {
    ...DEFAULT_REQUEST_SETTINGS,
    timeoutMs: workspaceDefaults.timeoutMs,
    verifySsl: workspaceDefaults.verifySsl,
    followRedirects: workspaceDefaults.followRedirects,
    proxyUrl: workspaceDefaults.proxyUrl.trim() || null,
    ...(settings ?? {}),
  };

  const patch = (partial: Partial<RequestSettings>) => {
    onChange({ ...effective, ...partial });
  };

  const httpVersion: HttpVersionSetting = effective.httpVersion ?? "auto";

  return (
    <div className="flex flex-col divide-y divide-[var(--vz-border-card)] text-xs">
      {/* HTTP version */}
      <div className="flex items-start justify-between gap-6 py-3.5 first:pt-1">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[var(--vz-text-primary)]">HTTP version</span>
            <span className="rounded-md border border-indigo-400/50 bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide text-indigo-500 dark:text-indigo-300">
              NEW
            </span>
          </div>
          <p className="text-[var(--vz-text-muted)]">
            Select the HTTP version to use for sending the request.
          </p>
        </div>
        <div className="flex w-44 shrink-0 flex-col items-start gap-1">
          <select
            aria-label="HTTP version"
            value={httpVersion}
            onChange={(e) => patch({ httpVersion: e.target.value as HttpVersionSetting })}
            className="h-8 w-full rounded-lg border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-2.5 text-xs font-medium text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
          >
            <option value="auto">Auto</option>
            <option value="http1">HTTP/1.x</option>
            <option value="http2">HTTP/2</option>
          </select>
          <span className="text-[11px] text-[var(--vz-text-muted)]">
            Default:{" "}
            <button
              type="button"
              onClick={onOpenWorkspaceSettings}
              className="underline decoration-dotted underline-offset-2 hover:text-[var(--vz-primary)]"
            >
              Settings
            </button>
          </span>
        </div>
      </div>

      {/* Enable SSL certificate verification */}
      <div className="flex items-start justify-between gap-6 py-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor="req-set-ssl"
            className="font-semibold text-[var(--vz-text-primary)]"
          >
            Enable SSL certificate verification
          </label>
          <p className="text-[var(--vz-text-muted)]">
            Verify SSL certificates when sending a request. Verification failures will result in
            the request being aborted.
          </p>
        </div>
        <div className="flex w-44 shrink-0 flex-col items-start gap-1">
          <ToggleSwitch
            id="req-set-ssl"
            label="Enable SSL certificate verification"
            checked={effective.verifySsl}
            onToggle={(verifySsl) => patch({ verifySsl })}
          />
          <span className="text-[11px] text-[var(--vz-text-muted)]">
            Default:{" "}
            <button
              type="button"
              onClick={onOpenWorkspaceSettings}
              className="underline decoration-dotted underline-offset-2 hover:text-[var(--vz-primary)]"
            >
              Settings
            </button>
          </span>
        </div>
      </div>

      {/* Automatically follow redirects */}
      <div className="flex items-start justify-between gap-6 py-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor="req-set-redirects"
            className="font-semibold text-[var(--vz-text-primary)]"
          >
            Automatically follow redirects
          </label>
          <p className="text-[var(--vz-text-muted)]">
            Follow HTTP 3xx responses as redirects.
          </p>
        </div>
        <div className="flex w-44 shrink-0 flex-col items-start gap-1">
          <ToggleSwitch
            id="req-set-redirects"
            label="Automatically follow redirects"
            checked={effective.followRedirects}
            onToggle={(followRedirects) => patch({ followRedirects })}
          />
          <span className="text-[11px] text-[var(--vz-text-muted)]">
            Default:{" "}
            <button
              type="button"
              onClick={onOpenWorkspaceSettings}
              className="underline decoration-dotted underline-offset-2 hover:text-[var(--vz-primary)]"
            >
              Settings
            </button>
          </span>
        </div>
      </div>

      {/* Follow original HTTP Method */}
      <div className="flex items-start justify-between gap-6 py-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor="req-set-orig-method"
            className="font-semibold text-[var(--vz-text-primary)]"
          >
            Follow original HTTP Method
          </label>
          <p className="text-[var(--vz-text-muted)]">
            Redirect with the original HTTP method instead of the default behavior of redirecting
            with GET.
          </p>
        </div>
        <div className="flex w-44 shrink-0 items-center">
          <ToggleSwitch
            id="req-set-orig-method"
            label="Follow original HTTP Method"
            checked={Boolean(effective.followOriginalHttpMethod)}
            onToggle={(followOriginalHttpMethod) => patch({ followOriginalHttpMethod })}
          />
        </div>
      </div>

      {/* Follow Authorization header */}
      <div className="flex items-start justify-between gap-6 py-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor="req-set-follow-auth"
            className="font-semibold text-[var(--vz-text-primary)]"
          >
            Follow Authorization header
          </label>
          <p className="text-[var(--vz-text-muted)]">
            Retain authorization header when a redirect happens to a different hostname.
          </p>
        </div>
        <div className="flex w-44 shrink-0 items-center">
          <ToggleSwitch
            id="req-set-follow-auth"
            label="Follow Authorization header"
            checked={Boolean(effective.followAuthorizationHeader)}
            onToggle={(followAuthorizationHeader) => patch({ followAuthorizationHeader })}
          />
        </div>
      </div>

      {/* Remove referer header on redirect */}
      <div className="flex items-start justify-between gap-6 py-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor="req-set-remove-referer"
            className="font-semibold text-[var(--vz-text-primary)]"
          >
            Remove referer header on redirect
          </label>
          <p className="text-[var(--vz-text-muted)]">
            Remove the referer header when a redirect happens.
          </p>
        </div>
        <div className="flex w-44 shrink-0 items-center">
          <ToggleSwitch
            id="req-set-remove-referer"
            label="Remove referer header on redirect"
            checked={Boolean(effective.removeRefererOnRedirect)}
            onToggle={(removeRefererOnRedirect) => patch({ removeRefererOnRedirect })}
          />
        </div>
      </div>

      {/* Request timeout & Max redirects */}
      <div className="flex items-start justify-between gap-6 py-3.5">
        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor="req-set-timeout"
            className="font-semibold text-[var(--vz-text-primary)]"
          >
            Request timeout (ms)
          </label>
          <p className="text-[var(--vz-text-muted)]">
            Set how long Velloz waits for a response before aborting this request.
          </p>
        </div>
        <div className="flex w-44 shrink-0 items-center gap-2">
          <input
            id="req-set-timeout"
            type="number"
            min={500}
            step={500}
            value={effective.timeoutMs}
            onChange={(e) =>
              patch({ timeoutMs: Math.max(500, Number(e.target.value) || 30_000) })
            }
            className="h-8 w-28 rounded-lg border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] px-2.5 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
          />
          <span className="font-mono text-[11px] text-[var(--vz-text-muted)]">ms</span>
        </div>
      </div>

      {/* Use Cookie Jar */}
      <div className="flex items-start justify-between gap-6 py-3.5 last:pb-1">
        <div className="flex min-w-0 flex-col gap-1">
          <label
            htmlFor="req-set-cookies"
            className="font-semibold text-[var(--vz-text-primary)]"
          >
            Disable cookie jar
          </label>
          <p className="text-[var(--vz-text-muted)]">
            Prevent cookies used in this request from being stored in or read from the local
            cookie jar.
          </p>
        </div>
        <div className="flex w-44 shrink-0 items-center">
          <ToggleSwitch
            id="req-set-cookies"
            label="Disable cookie jar"
            checked={!effective.useCookieJar}
            onToggle={(disabled) => patch({ useCookieJar: !disabled })}
          />
        </div>
      </div>
    </div>
  );
}
