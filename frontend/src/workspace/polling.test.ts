import { afterEach, describe, expect, it, vi } from "vitest";
import { createPoller } from "./polling";

afterEach(() => vi.useRealTimers());

describe("polling", () => {
  it("skips busy ticks and queues one explicit refresh", async () => {
    const resolvers: Array<(n: number) => void> = [];
    const load = vi.fn(() => new Promise<number>(resolve => resolvers.push(resolve)));
    const deliver = vi.fn(), fail = vi.fn();
    const poller = createPoller(load, deliver, fail);
    const pending = poller.refresh();
    void poller.refresh(false);
    void poller.refresh();
    void poller.refresh();
    expect(load).toHaveBeenCalledTimes(1);
    resolvers[0](1);
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(2);
    resolvers[1](2);
    await pending;
    expect(deliver).toHaveBeenCalledExactlyOnceWith(2);
    expect(fail).not.toHaveBeenCalled();
    poller.stop();
  });

  it("aborts on stop without delivering an error", async () => {
    let signal: AbortSignal | undefined;
    const deliver = vi.fn(), fail = vi.fn();
    const poller = createPoller(s => {
      signal = s;
      return new Promise((_, reject) => s.addEventListener("abort", () => reject(Error("aborted"))));
    }, deliver, fail);
    const pending = poller.refresh();
    poller.stop();
    await pending;
    expect(signal?.aborted).toBe(true);
    expect(deliver).not.toHaveBeenCalled();
    expect(fail).not.toHaveBeenCalled();
  });

  it("recovers after a timed-out request", async () => {
    vi.useFakeTimers();
    let first = true;
    const deliver = vi.fn(), fail = vi.fn();
    const poller = createPoller(s => {
      if (!first) return Promise.resolve(3);
      first = false;
      return new Promise<number>((_, reject) => s.addEventListener("abort", () => reject(Error("aborted"))));
    }, deliver, fail);
    const pending = poller.refresh();
    await vi.advanceTimersByTimeAsync(60000);
    await pending;
    expect(fail).toHaveBeenCalledWith(new Error("Refresh timed out."));
    await poller.refresh(false);
    expect(deliver).toHaveBeenCalledWith(3);
    poller.stop();
  });
});
