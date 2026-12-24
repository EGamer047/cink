import { afterEach, describe, expect, it, vi } from "vitest";
import { startSettingsPolling } from "./sectionActivity";

describe("settings polling", () => {
  afterEach(() => vi.useRealTimers());

  it("stops when a section closes and resumes when reopened", () => {
    vi.useFakeTimers();
    const load = vi.fn();
    const close = startSettingsPolling(load, () => true);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(5000);
    expect(load).toHaveBeenCalledTimes(2);
    close();
    vi.advanceTimersByTime(15000);
    expect(load).toHaveBeenCalledTimes(2);
    const closeAgain = startSettingsPolling(load, () => true);
    expect(load).toHaveBeenCalledTimes(3);
    closeAgain();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("skips polls while the page is hidden or a dialog is open", () => {
    vi.useFakeTimers();
    let visible = false;
    const load = vi.fn();
    const stop = startSettingsPolling(load, () => visible);
    vi.advanceTimersByTime(10000);
    expect(load).not.toHaveBeenCalled();
    visible = true;
    vi.advanceTimersByTime(5000);
    expect(load).toHaveBeenCalledTimes(1);
    stop();
  });
});
