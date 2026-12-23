/**
 * Formats and minifies JSON strings while preserving original key order
 * and both quoted ("{{var}}") and unquoted ({{var}}) variable placeholders.
 */
const PLACEHOLDER_PREFIX = "__VELLOZ_VAR_";

interface PlaceholderRecord {
  token: string;
  original: string;
  unquoted: boolean;
}

function maskVariables(input: string): { masked: string; records: PlaceholderRecord[] } {
  const records: PlaceholderRecord[] = [];
  let inString = false;
  let escaped = false;
  let out = "";
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      i += 1;
      continue;
    }

    if (ch === "\"") {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "{" && input[i + 1] === "{") {
      const end = input.indexOf("}}", i + 2);
      if (end !== -1) {
        const original = input.slice(i, end + 2);
        const token = `"${PLACEHOLDER_PREFIX}${records.length}__"`;
        records.push({ token, original, unquoted: true });
        out += token;
        i = end + 2;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return { masked: out, records };
}

function unmaskVariables(output: string, records: PlaceholderRecord[]): string {
  let restored = output;
  for (const rec of records) {
    restored = restored.replace(rec.token, rec.original);
  }
  return restored;
}

export function beautifyJson(raw: string, indent = 2): string {
  const { masked, records } = maskVariables(raw);
  const parsed: unknown = JSON.parse(masked);
  const formatted = JSON.stringify(parsed, null, indent);
  return unmaskVariables(formatted, records);
}

export function minifyJson(raw: string): string {
  const { masked, records } = maskVariables(raw);
  const parsed: unknown = JSON.parse(masked);
  const minified = JSON.stringify(parsed);
  return unmaskVariables(minified, records);
}
