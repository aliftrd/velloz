import { describe, expect, it } from "vitest";
import {
  backfillRequestParams,
  buildUrlWithParams,
  parseQueryParamsFromUrl,
  syncParamsFromUrl,
} from "../lib/urlParams";
import { useWorkbenchStore } from "../store/useWorkbenchStore";
import type { KeyValue } from "../types/velloz";

describe("urlParams — bidirectional URL <-> Params sync", () => {
  it("parses query parameters from URL with {{variable}} base", () => {
    const url = "{{baseUrl}}/fp/api/timeoff/nik?nik=1056616&tgl_awal=2026-10-27&tgl_akhir=2026-11-27";
    const params = parseQueryParamsFromUrl(url);
    expect(params).toHaveLength(3);
    expect(params.map((p) => [p.key, p.value, p.enabled])).toEqual([
      ["nik", "1056616", true],
      ["tgl_awal", "2026-10-27", true],
      ["tgl_akhir", "2026-11-27", true],
    ]);
  });

  it("reuses IDs and preserves disabled rows when syncing URL -> Params", () => {
    const existing = [
      { id: "p-1", key: "nik", value: "1056616", enabled: true },
      { id: "p-off", key: "debug", value: "true", enabled: false },
    ];
    const next = syncParamsFromUrl("{{baseUrl}}/api?nik=9999&limit=20", existing);
    expect(next).toHaveLength(3);
    expect(next[0]).toEqual({ id: "p-1", key: "nik", value: "9999", enabled: true });
    expect(next[1].key).toBe("limit");
    expect(next[1].value).toBe("20");
    expect(next[2]).toEqual({ id: "p-off", key: "debug", value: "true", enabled: false });
  });

  it("rebuilds URL from enabled params while keeping {{variables}} and #hash intact", () => {
    const url = "{{baseUrl}}/search?old=1#results";
    const next = buildUrlWithParams(url, [
      { id: "1", key: "q", value: "{{searchTerm}}", enabled: true },
      { id: "2", key: "skip", value: "yes", enabled: false },
      { id: "3", key: "limit", value: "10", enabled: true },
    ]);
    expect(next).toBe("{{baseUrl}}/search?q={{searchTerm}}&limit=10#results");
  });

  it("backfills empty params when opening or updating a request tab", () => {
    const req = backfillRequestParams({
      url: "{{baseUrl}}/fp/api/timeoff/nik?nik=1056616",
      params: [] as KeyValue[],
    });
    expect(req.params).toHaveLength(1);
    expect(req.params[0].key).toBe("nik");
    expect(req.params[0].value).toBe("1056616");

    const tab = useWorkbenchStore.getState().openNewTab("http", "by nik");
    useWorkbenchStore
      .getState()
      .updateTabUrl(tab.id, "{{baseUrl}}/fp/api/timeoff/nik?nik=1056616&tgl_awal=2026-10-27");
    const updated = useWorkbenchStore.getState().tabs.find((t) => t.id === tab.id);
    expect(updated?.request?.params).toHaveLength(2);

    // Disabling second param removes it from URL while keeping the disabled row in Params
    const params = updated!.request!.params.map((p, idx) =>
      idx === 1 ? { ...p, enabled: false } : p,
    );
    useWorkbenchStore.getState().updateTabRequest(tab.id, { params });
    const afterToggle = useWorkbenchStore.getState().tabs.find((t) => t.id === tab.id);
    expect(afterToggle?.url).toBe("{{baseUrl}}/fp/api/timeoff/nik?nik=1056616");
    expect(afterToggle?.request?.params).toHaveLength(2);
    expect(afterToggle?.request?.params[1].enabled).toBe(false);
  });
});
