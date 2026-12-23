import { useState } from "react";
import { FileText } from "lucide-react";
import type { RequestItem } from "../../types/velloz";
import { MarkdownPreview } from "../shared/MarkdownPreview";

interface HttpDocsTabProps {
  request: RequestItem;
  onChangeDescription: (description: string) => void;
}

export function HttpDocsTab({ request, onChangeDescription }: HttpDocsTabProps) {
  const [docsMode, setDocsMode] = useState<"edit" | "split" | "preview">("split");

  const insertTemplate = () => {
    const paramRows = request.params.length
      ? request.params.map((p) => `| \`${p.key}\` | \`${p.value}\` | Query parameter |`).join("\n")
      : "| `limit` | `20` | Page size |";
    const template = [
      `# ${request.method} ${request.name}`,
      "",
      `Endpoint: \`${request.url}\``,
      "",
      "## Parameters",
      "",
      "| Name | Example | Description |",
      "| --- | --- | --- |",
      paramRows,
      "",
      "## Notes",
      "",
      "- Document authentication requirements and expected status codes here.",
    ].join("\n");
    onChangeDescription(template);
  };

  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 rounded-full border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-0.5">
          {(
            [
              ["edit", "Edit"],
              ["split", "Split"],
              ["preview", "Preview"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              onClick={() => setDocsMode(m)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                docsMode === m
                  ? "bg-[var(--vz-surface)] text-[var(--vz-primary)] shadow-sm"
                  : "text-[var(--vz-text-secondary)] hover:text-[var(--vz-text-primary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={insertTemplate}
          className="vz-btn-pill inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold"
        >
          <FileText className="h-3 w-3" strokeWidth={1.75} />
          Insert MD Template
        </button>
      </div>

      <div
        className={`grid min-h-0 flex-1 gap-2 ${
          docsMode === "split" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {docsMode !== "preview" && (
          <textarea
            aria-label="Request Markdown documentation"
            value={request.description ?? ""}
            onChange={(e) => onChangeDescription(e.target.value)}
            placeholder={"# Endpoint Docs\n\nWrite **Markdown** documentation for this request..."}
            className="h-full min-h-32 w-full resize-none rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3 font-mono text-xs leading-relaxed text-[var(--vz-text-primary)] outline-none transition-[border-color,box-shadow] duration-150 focus:border-[var(--vz-primary-brand)] focus:shadow-[inset_0_0_0_1px_var(--vz-primary-brand)]"
          />
        )}
        {docsMode !== "edit" && (
          <div className="h-full min-h-32 overflow-y-auto rounded-2xl border border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] p-3">
            <MarkdownPreview source={request.description ?? ""} />
          </div>
        )}
      </div>
    </div>
  );
}
