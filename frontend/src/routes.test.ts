import { describe, expect, it } from "vitest";
import { legacyPageUrl, pageUrl, pages } from "./routes";
describe("page navigation", () => {
  it("provides distinct React routes and legacy fallback links", () => {
    for (const page of pages) {
      expect(pageUrl(page)).toBe("/ui/"+page);
      expect(legacyPageUrl(page)).toBe("/?ui=legacy#"+page);
    }
  });
});
