import { useState } from "react";
import { CodeEditor } from "../shared/CodeEditor";

const VZ_PRE_SNIPPETS = [
  {
    label: "Set Env Var",
    code: "vz.environment.set('timestamp', String(Date.now()));",
  },
  {
    label: "Set Global Var",
    code: "vz.globals.set('trace_id', 'vz-' + Date.now());",
  },
  {
    label: "Log Debug",
    code: "console.log('Sending request...');",
  },
];

const VZ_POST_SNIPPETS = [
  {
    label: "Status is 200",
    code: "vz.test('Status code is 200', () => {\n  vz.expect(vz.response.code).to.eql(200);\n});",
  },
  {
    label: "Response < 2s",
    code: "vz.test('Response time is under 2000ms', () => {\n  vz.expect(vz.response.responseTime).to.be.below(2000);\n});",
  },
  {
    label: "JSON Property",
    code: "vz.test('Response has data', () => {\n  const body = vz.response.json();\n  vz.expect(body).to.have.property('data');\n});",
  },
  {
    label: "Extract Token",
    code: "const body = vz.response.json();\nvz.environment.set('auth_token', body.token ?? '');",
  },
  {
    label: "Log Response",
    code: "console.log(vz.response.json());",
  },
];

interface HttpScriptsTabProps {
  preRequestScript: string;
  testScript: string;
  onChangePre: (script: string) => void;
  onChangePost: (script: string) => void;
}

export function HttpScriptsTab({
  preRequestScript,
  testScript,
  onChangePre,
  onChangePost,
}: HttpScriptsTabProps) {
  const [scriptPhase, setScriptPhase] = useState<"pre" | "post">("post");

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-0.5">
          <button
            type="button"
            onClick={() => setScriptPhase("pre")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1 text-[11px] font-semibold transition-colors ${
              scriptPhase === "pre"
                ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
            }`}
          >
            <span>Pre-request</span>
            {preRequestScript.trim() && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setScriptPhase("post")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1 text-[11px] font-semibold transition-colors ${
              scriptPhase === "post"
                ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
            }`}
          >
            <span>Post-response</span>
            {testScript.trim() && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 font-mono text-[10px] font-semibold text-[var(--vz-text-muted)]">
            vz snippets:
          </span>
          {(scriptPhase === "pre" ? VZ_PRE_SNIPPETS : VZ_POST_SNIPPETS).map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => {
                if (scriptPhase === "pre") {
                  const next = preRequestScript.trim()
                    ? `${preRequestScript.trimEnd()}\n\n${s.code}`
                    : s.code;
                  onChangePre(next);
                } else {
                  const next = testScript.trim() ? `${testScript.trimEnd()}\n\n${s.code}` : s.code;
                  onChangePost(next);
                }
              }}
              className="rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--vz-text-secondary)] transition-colors hover:border-[var(--vz-primary-brand)] hover:text-[var(--vz-primary)]"
            >
              + {s.label}
            </button>
          ))}
        </div>
      </div>

      {scriptPhase === "pre" ? (
        <CodeEditor
          ariaLabel="Pre-request vz script"
          value={preRequestScript}
          onChange={onChangePre}
          language="javascript"
          placeholder={
            "// Pre-request JavaScript using Velloz scripting API (vz)\n// Example: vz.environment.set('nonce', String(Date.now()));"
          }
          minHeight="128px"
        />
      ) : (
        <CodeEditor
          ariaLabel="Post-response vz script"
          value={testScript}
          onChange={onChangePost}
          language="javascript"
          placeholder={
            "vz.test('Status code is 200', () => {\n  vz.expect(vz.response.code).to.eql(200);\n});"
          }
          minHeight="128px"
        />
      )}
    </div>
  );
}
