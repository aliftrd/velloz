import type { KeyValue } from "../types/velloz";

function makeParamId(index: number): string {
  return `p-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 5)}`;
}

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    return raw;
  }
}

/**
 * Encodes a query param key/value while preserving {{variable}} tokens verbatim.
 */
function encodeQuerySegment(raw: string): string {
  const parts = raw.split(/(\{\{\s*[^{}\s]+\s*\}\})/g);
  return parts
    .map((part) => {
      if (/^\{\{\s*[^{}\s]+\s*\}\}$/.test(part)) return part;
      return encodeURIComponent(part);
    })
    .join("");
}

/**
 * Splits a URL string into base (before `?`), query string (between `?` and `#`), and hash (starting with `#`).
 */
function splitUrlParts(url: string): { base: string; query: string; hasQueryMark: boolean; hash: string } {
  const hashIdx = url.indexOf("#");
  const withoutHash = hashIdx >= 0 ? url.slice(0, hashIdx) : url;
  const hash = hashIdx >= 0 ? url.slice(hashIdx) : "";
  const qIdx = withoutHash.indexOf("?");
  if (qIdx < 0) {
    return { base: withoutHash, query: "", hasQueryMark: false, hash };
  }
  return {
    base: withoutHash.slice(0, qIdx),
    query: withoutHash.slice(qIdx + 1),
    hasQueryMark: true,
    hash,
  };
}

/**
 * Parses query parameters from a URL string into enabled KeyValue rows.
 * Safe for {{variable}} tokens in base URL, keys, and values.
 */
export function parseQueryParamsFromUrl(url: string): KeyValue[] {
  const { query } = splitUrlParts(url);
  if (!query) return [];
  const pairs = query.split("&").filter((seg) => seg.length > 0);
  return pairs.map((seg, idx) => {
    const eqIdx = seg.indexOf("=");
    const rawKey = eqIdx >= 0 ? seg.slice(0, eqIdx) : seg;
    const rawVal = eqIdx >= 0 ? seg.slice(eqIdx + 1) : "";
    return {
      id: makeParamId(idx),
      key: safeDecode(rawKey),
      value: safeDecode(rawVal),
      enabled: true,
    };
  });
}

/**
 * Synchronizes Params rows from an updated URL string while:
 * - reusing existing IDs for matching enabled rows (prevents input focus loss)
 * - preserving disabled rows so unchecked params aren't lost when editing URL
 */
export function syncParamsFromUrl(url: string, existing: KeyValue[]): KeyValue[] {
  const { query } = splitUrlParts(url);
  const disabledRows = existing.filter((p) => !p.enabled);
  const enabledPool = existing.filter((p) => p.enabled);

  if (!query) {
    return disabledRows;
  }

  const parsed = query
    .split("&")
    .filter((seg) => seg.length > 0)
    .map((seg) => {
      const eqIdx = seg.indexOf("=");
      return {
        key: safeDecode(eqIdx >= 0 ? seg.slice(0, eqIdx) : seg),
        value: safeDecode(eqIdx >= 0 ? seg.slice(eqIdx + 1) : ""),
      };
    });

  const usedPoolIndices = new Set<number>();
  const nextEnabled: KeyValue[] = parsed.map((entry, idx) => {
    // Prefer exact position match first, then first unused row with same key
    let matchIdx = -1;
    if (
      idx < enabledPool.length &&
      !usedPoolIndices.has(idx) &&
      enabledPool[idx].key === entry.key
    ) {
      matchIdx = idx;
    } else {
      matchIdx = enabledPool.findIndex((p, i) => !usedPoolIndices.has(i) && p.key === entry.key);
    }
    if (matchIdx >= 0) {
      usedPoolIndices.add(matchIdx);
      const prev = enabledPool[matchIdx];
      return { ...prev, key: entry.key, value: entry.value, enabled: true };
    }
    return {
      id: makeParamId(idx),
      key: entry.key,
      value: entry.value,
      enabled: true,
    };
  });

  return [...nextEnabled, ...disabledRows];
}

/**
 * Rebuilds the URL's query string from enabled Params rows while keeping scheme,
 * {{variable}} placeholders, path, and #hash intact.
 */
export function buildUrlWithParams(url: string, params: KeyValue[]): string {
  const { base, hash } = splitUrlParts(url);
  const active = params.filter((p) => p.enabled && p.key.trim().length > 0);
  if (active.length === 0) {
    return `${base}${hash}`;
  }
  const qs = active
    .map((p) => `${encodeQuerySegment(p.key)}=${encodeQuerySegment(p.value)}`)
    .join("&");
  return `${base}?${qs}${hash}`;
}

/**
 * Backfills empty params from URL query string when opening or hydrating a request.
 */
export function backfillRequestParams<T extends { url: string; params: KeyValue[] }>(req: T): T {
  if (req.params && req.params.length > 0) return req;
  const parsed = parseQueryParamsFromUrl(req.url);
  if (parsed.length === 0) return req;
  return { ...req, params: parsed };
}
