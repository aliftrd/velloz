import { describe, expect, it } from "vitest";
import { beautifyJson, minifyJson } from "../lib/jsonFormat";

describe("jsonFormat", () => {
  it("preserves key order and quoted/unquoted {{variables}}", () => {
    const input = '{"b": {{userId}}, "a": "{{token}}", "c": true}';
    const pretty = beautifyJson(input);
    expect(pretty).toContain('"b": {{userId}}');
    expect(pretty).toContain('"a": "{{token}}"');
    expect(pretty.indexOf('"b"')).toBeLessThan(pretty.indexOf('"a"'));

    const mini = minifyJson(pretty);
    expect(mini).toBe('{"b":{{userId}},"a":"{{token}}","c":true}');
  });
});
