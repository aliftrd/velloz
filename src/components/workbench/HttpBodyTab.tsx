import { ChevronDown, Wand2 } from "lucide-react";
import type { BodyConfig, KeyValue } from "../../types/velloz";
import { CodeEditor } from "../shared/CodeEditor";
import { KeyValueTable } from "../shared/KeyValueTable";

interface HttpBodyTabProps {
  tabId: string;
  body: BodyConfig;
  bodyMode: BodyConfig["mode"];
  rawLang: string;
  rawBody: string;
  formData: KeyValue[];
  urlEncoded: KeyValue[];
  onChangeBody: (body: BodyConfig) => void;
  onBeautify: () => void;
  onMinify: () => void;
}

export function HttpBodyTab({
  tabId,
  body,
  bodyMode,
  rawLang,
  rawBody,
  formData,
  urlEncoded,
  onChangeBody,
  onBeautify,
  onMinify,
}: HttpBodyTabProps) {
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["none", "none"],
              ["formdata", "form-data"],
              ["urlencoded", "urlencoded"],
              ["raw", "raw"],
              ["binary", "binary"],
            ] as const
          ).map(([m, label]) => {
            const selected = bodyMode === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => {
                  if (m === "none") onChangeBody({ mode: "none" });
                  else if (m === "raw")
                    onChangeBody({
                      mode: "raw",
                      language: rawLang || "json",
                      content: rawBody,
                    });
                  else if (m === "urlencoded")
                    onChangeBody({ mode: "urlencoded", entries: urlEncoded });
                  else if (m === "binary")
                    onChangeBody({
                      mode: "binary",
                      filePath: body.mode === "binary" ? body.filePath : "",
                    });
                  else onChangeBody({ mode: "formdata", entries: formData });
                }}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  selected
                    ? "bg-[var(--vz-primary-soft)] text-[var(--vz-primary)]"
                    : "bg-[var(--vz-surface-subtle)] text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
                }`}
              >
                {label}
              </button>
            );
          })}
          {bodyMode === "raw" && (
            <div className="relative shrink-0">
              <select
                aria-label="Raw body language"
                value={rawLang}
                onChange={(e) =>
                  onChangeBody({ mode: "raw", language: e.target.value, content: rawBody })
                }
                className="cursor-pointer appearance-none rounded-full border border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] py-1 pl-3 pr-7 font-mono text-[11px] font-semibold text-[var(--vz-text-primary)] outline-none"
              >
                <option value="json">JSON</option>
                <option value="text">Text</option>
                <option value="xml">XML</option>
                <option value="html">HTML</option>
                <option value="javascript">JavaScript</option>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-[var(--vz-text-muted)]"
                strokeWidth={2}
              />
            </div>
          )}
        </div>

        {bodyMode === "raw" && rawLang === "json" && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onBeautify}
              className="vz-btn-pill inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold"
            >
              <Wand2 className="h-3 w-3" strokeWidth={1.75} /> Beautify
            </button>
            <button
              type="button"
              onClick={onMinify}
              className="vz-btn-pill inline-flex h-7 items-center rounded-full px-2.5 text-[11px] font-semibold"
            >
              Minify
            </button>
          </div>
        )}
      </div>

      {bodyMode === "none" && (
        <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] p-6 text-xs text-[var(--vz-text-muted)]">
          <p className="max-w-md text-center leading-relaxed">
            This request does not have a body. Select{" "}
            <strong className="font-semibold text-[var(--vz-text-secondary)]">
              raw (JSON / Text / XML)
            </strong>
            ,{" "}
            <strong className="font-semibold text-[var(--vz-text-secondary)]">form-data</strong>,{" "}
            <strong className="font-semibold text-[var(--vz-text-secondary)]">urlencoded</strong>,
            or <strong className="font-semibold text-[var(--vz-text-secondary)]">binary</strong>{" "}
            above.
          </p>
        </div>
      )}

      {bodyMode === "raw" && (
        <CodeEditor
          ariaLabel="Raw request body"
          value={rawBody}
          onChange={(content) => onChangeBody({ mode: "raw", language: rawLang, content })}
          language={
            rawLang === "json" ? "json" : rawLang === "javascript" ? "javascript" : "text"
          }
          placeholder={'{\n  "filter": { "role": "maintainer", "active": true }\n}'}
          minHeight="120px"
        />
      )}

      {bodyMode === "binary" && (
        <div className="flex flex-col gap-2 rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 text-xs">
          <label
            htmlFor={`bin-path-${tabId}`}
            className="font-semibold text-[var(--vz-text-primary)]"
          >
            Binary File Path
          </label>
          <input
            id={`bin-path-${tabId}`}
            value={body.mode === "binary" ? body.filePath : ""}
            onChange={(e) => onChangeBody({ mode: "binary", filePath: e.target.value })}
            placeholder="/path/to/payload.bin"
            className="h-9 rounded-xl border border-[var(--vz-border-subtle)] bg-[var(--vz-surface)] px-3 font-mono text-xs text-[var(--vz-text-primary)] outline-none focus:ring-2 focus:ring-[var(--vz-primary-brand)]"
          />
          <p className="text-[11px] text-[var(--vz-text-muted)]">
            Velloz streams the raw file bytes directly from disk in the Tauri desktop runtime.
          </p>
        </div>
      )}

      {bodyMode === "urlencoded" && (
        <KeyValueTable
          rows={urlEncoded}
          onChange={(entries) => onChangeBody({ mode: "urlencoded", entries })}
        />
      )}

      {bodyMode === "formdata" && (
        <KeyValueTable
          rows={formData}
          onChange={(entries) => onChangeBody({ mode: "formdata", entries })}
        />
      )}
    </div>
  );
}
