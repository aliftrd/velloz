import { useMemo, type ReactNode } from "react";

interface ColoredResponseBodyProps {
  content: string;
  contentType?: string;
  showLineNumbers?: boolean;
}

function highlightJsonLine(line: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const re =
    /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false)\b|\b(null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],:])/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;

  while ((m = re.exec(line)) !== null) {
    if (m.index > last) {
      tokens.push(line.slice(last, m.index));
    }
    const [full, str, colon, boolVal, nullVal, numVal, punct] = m;
    if (str !== undefined) {
      if (colon) {
        tokens.push(
          <span key={k++} style={{ color: "var(--vz-syn-key)", fontWeight: 600 }}>
            {str}
          </span>,
        );
        tokens.push(
          <span key={k++} style={{ color: "var(--vz-syn-punct)" }}>
            {colon}
          </span>,
        );
      } else {
        tokens.push(
          <span key={k++} style={{ color: "var(--vz-syn-string)" }}>
            {str}
          </span>,
        );
      }
    } else if (boolVal !== undefined) {
      tokens.push(
        <span key={k++} style={{ color: "var(--vz-syn-bool)", fontWeight: 600 }}>
          {boolVal}
        </span>,
      );
    } else if (nullVal !== undefined) {
      tokens.push(
        <span key={k++} style={{ color: "var(--vz-syn-null)", fontWeight: 600 }}>
          {nullVal}
        </span>,
      );
    } else if (numVal !== undefined) {
      tokens.push(
        <span key={k++} style={{ color: "var(--vz-syn-number)" }}>
          {numVal}
        </span>,
      );
    } else if (punct !== undefined) {
      tokens.push(
        <span key={k++} style={{ color: "var(--vz-syn-punct)" }}>
          {punct}
        </span>,
      );
    } else {
      tokens.push(full);
    }
    last = re.lastIndex;
  }

  if (last < line.length) {
    tokens.push(line.slice(last));
  }
  return tokens;
}

function highlightMarkupLine(line: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const re = /(<\/?[a-zA-Z0-9:-]+)|(\/?>)|([a-zA-Z0-9:-]+=)("[^"]*"|'[^']*')/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;

  while ((m = re.exec(line)) !== null) {
    if (m.index > last) {
      tokens.push(line.slice(last, m.index));
    }
    const [full, openTag, closeTag, attrName, attrVal] = m;
    if (openTag) {
      tokens.push(
        <span key={k++} style={{ color: "var(--vz-syn-key)", fontWeight: 600 }}>
          {openTag}
        </span>,
      );
    } else if (closeTag) {
      tokens.push(
        <span key={k++} style={{ color: "var(--vz-syn-punct)" }}>
          {closeTag}
        </span>,
      );
    } else if (attrName && attrVal) {
      tokens.push(
        <span key={k++} style={{ color: "var(--vz-syn-bool)" }}>
          {attrName}
        </span>,
      );
      tokens.push(
        <span key={k++} style={{ color: "var(--vz-syn-string)" }}>
          {attrVal}
        </span>,
      );
    } else {
      tokens.push(full);
    }
    last = re.lastIndex;
  }

  if (last < line.length) {
    tokens.push(line.slice(last));
  }
  return tokens;
}

function detectFormat(content: string, contentType?: string): "json" | "markup" | "text" {
  const ct = (contentType ?? "").toLowerCase();
  const trimmed = content.trim();
  if (ct.includes("json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    return "json";
  }
  if (ct.includes("xml") || ct.includes("html") || trimmed.startsWith("<")) {
    return "markup";
  }
  return "text";
}

export function ColoredResponseBody({
  content,
  contentType,
  showLineNumbers = true,
}: ColoredResponseBodyProps) {
  const format = useMemo(() => detectFormat(content, contentType), [content, contentType]);
  const lines = useMemo(() => content.split("\n"), [content]);

  return (
    <div
      data-syntax-format={format}
      className="font-mono text-[13px] leading-relaxed text-[var(--vz-text-primary)]"
    >
      {lines.map((line, idx) => (
        <div key={idx} className="flex items-start gap-3">
          {showLineNumbers && (
            <span
              aria-hidden="true"
              className="w-8 shrink-0 select-none text-right text-[11px] tabular-nums text-[var(--vz-text-muted)] opacity-70"
            >
              {idx + 1}
            </span>
          )}
          <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">
            {format === "json"
              ? highlightJsonLine(line)
              : format === "markup"
                ? highlightMarkupLine(line)
                : line || " "}
          </span>
        </div>
      ))}
    </div>
  );
}
