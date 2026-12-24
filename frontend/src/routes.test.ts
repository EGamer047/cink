import { describe, expect, it } from "vitest";
import { pageUrl, pages } from "./routes";
describe("page navigation", () => {
  it("provides distinct React routes", () => {
    for (const page of pages) {
      expect(pageUrl(page)).toBe("/ui/"+page);
    }
  });
});
