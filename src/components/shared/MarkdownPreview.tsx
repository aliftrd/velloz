import type { ReactNode } from "react";

interface MarkdownPreviewProps {
  source: string;
  emptyText?: string;
}

function isSafeHref(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("#")
  );
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe =
    /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const k = `inl-${keyIdx++}`;
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={k}
          className="rounded-md bg-[var(--vz-primary-soft)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--vz-primary)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={k} className="font-bold text-[var(--vz-text-primary)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      nodes.push(
        <em key={k} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("[")) {
      const m = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        const [, label, href] = m;
        if (isSafeHref(href)) {
          nodes.push(
            <a
              key={k}
              href={href}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-[var(--vz-primary)] underline decoration-[var(--vz-primary)]/40 underline-offset-2 hover:decoration-[var(--vz-primary)]"
            >
              {label}
            </a>,
          );
        } else {
          nodes.push(label);
        }
      } else {
        nodes.push(token);
      }
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export function MarkdownPreview({
  source,
  emptyText = "No Markdown documentation yet. Switch to Edit or click Insert Template to document this request.",
}: MarkdownPreviewProps) {
  if (!source.trim()) {
    return (
      <div className="flex h-full min-h-28 items-center justify-center rounded-2xl border border-dashed border-[var(--vz-border-subtle)] bg-[var(--vz-surface-subtle)] p-6 text-center text-xs text-[var(--vz-text-muted)]">
        {emptyText}
      </div>
    );
  }

  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push(
        <div
          key={`blk-${blockKey++}`}
          className="overflow-hidden rounded-xl border border-[var(--vz-border-card)] bg-[var(--vz-surface)]"
        >
          {lang && (
            <div className="border-b border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)] px-3 py-1 font-mono text-[10px] font-semibold uppercase text-[var(--vz-text-muted)]">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-[var(--vz-text-primary)]">
            {codeLines.join("\n")}
          </pre>
        </div>,
      );
      continue;
    }

    // Headings (#, ##, ###)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInline(headingMatch[2]);
      const cls =
        level === 1
          ? "text-base font-bold text-[var(--vz-text-primary)] border-b border-[var(--vz-border-card)] pb-1.5"
          : level === 2
            ? "text-sm font-bold text-[var(--vz-text-primary)] pt-1"
            : "text-xs font-bold uppercase tracking-wide text-[var(--vz-text-secondary)] pt-1";
      blocks.push(
        <div key={`blk-${blockKey++}`} className={cls}>
          {content}
        </div>,
      );
      i++;
      continue;
    }

    // Horizontal rule
    if (/^([-*_]){3,}$/.test(trimmed)) {
      blocks.push(
        <hr key={`blk-${blockKey++}`} className="border-[var(--vz-border-card)]" />,
      );
      i++;
      continue;
    }

    // Table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1].trim())
    ) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i++;
      }
      blocks.push(
        <div
          key={`blk-${blockKey++}`}
          className="overflow-x-auto rounded-xl border border-[var(--vz-border-card)]"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--vz-border-card)] bg-[var(--vz-surface-subtle)]">
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="px-3 py-2 font-semibold text-[var(--vz-text-primary)]"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr
                  key={ri}
                  className="border-b border-[var(--vz-border-card)] last:border-b-0"
                >
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-3 py-2 text-[var(--vz-text-secondary)]">
                      {renderInline(row[ci] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={`blk-${blockKey++}`}
          className="border-l-2 border-[var(--vz-primary)] bg-[var(--vz-primary-soft)]/50 px-3 py-2 text-xs text-[var(--vz-text-secondary)] rounded-r-xl"
        >
          {renderInline(quoteLines.join(" "))}
        </blockquote>,
      );
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul
          key={`blk-${blockKey++}`}
          className="list-disc space-y-1 pl-5 text-xs text-[var(--vz-text-secondary)]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol
          key={`blk-${blockKey++}`}
          className="list-decimal space-y-1 pl-5 text-xs text-[var(--vz-text-secondary)]"
        >
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraph
    const paraLines: string[] = [trimmed];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith("```") &&
      !lines[i].trim().startsWith(">") &&
      !/^[-*+]\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    blocks.push(
      <p
        key={`blk-${blockKey++}`}
        className="text-xs leading-relaxed text-[var(--vz-text-secondary)]"
      >
        {renderInline(paraLines.join(" "))}
      </p>,
    );
  }

  return <div className="flex flex-col gap-3">{blocks}</div>;
}
