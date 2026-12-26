import { describe, expect, it } from "vitest";
import { dashboardLoadingState } from "./dashboardLoading";

describe("dashboard initial loading", () => {
  it("waits for initial data to avoid shifting charts", () => {
    expect(dashboardLoadingState(true, false, true, false)).toBe("waiting");
    expect(dashboardLoadingState(true, true, true, false)).toBe("ready");
  });

  it("shows available content when any initial request is slow", () => {
    expect(dashboardLoadingState(true, false, true, true)).toBe("partial");
    expect(dashboardLoadingState(false, true, false, true)).toBe("partial");
    expect(dashboardLoadingState(true, true, true, true)).toBe("ready");
  });
});
