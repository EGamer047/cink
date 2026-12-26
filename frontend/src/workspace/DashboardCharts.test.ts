import { describe, expect, it } from "vitest";
import { closedAreaPath, smoothPath } from "./DashboardCharts";

describe("dashboard chart paths", () => {
  it("omits the area path when no transfer samples exist", () => {
    expect(closedAreaPath(smoothPath([]), " L100 95 L0 95 Z")).toBeUndefined();
  });

  it("closes the area after a valid sample", () => {
    expect(closedAreaPath(smoothPath([[0, 50]]), " L100 95 L0 95 Z"))
      .toBe("M0 50 L100 95 L0 95 Z");
  });
});
