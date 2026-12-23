import { describe, expect, it } from "vitest";
import { filterHeaderTemplates, HTTP_HEADER_TEMPLATES } from "../lib/httpHeaders";

describe("httpHeaders", () => {
  it("includes at least 30 standard and API header templates", () => {
    expect(HTTP_HEADER_TEMPLATES.length).toBeGreaterThanOrEqual(30);
  });

  it("filters by key and category", () => {
    const auth = filterHeaderTemplates("AUTH");
    expect(auth.some((h) => h.key === "Authorization")).toBe(true);
  });
});
