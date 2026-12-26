import { useCallback, useEffect, useRef } from "react";

// Periodic ticks skip busy requests. Explicit refreshes queue one follow-up
// so a mutation made during a request is reflected in the next response.
export function createPoller<T>(
  load: (signal: AbortSignal) => Promise<T>, deliver: (value: T) => void, fail: (error: Error) => void
) {
  let active = true, queued = false, pending: Promise<void> | null = null;
  let controller: AbortController | null = null;
  function refresh(explicit = true): Promise<void> {
    if (!active) return Promise.resolve();
    if (pending) {
      if (explicit) queued = true;
      return pending;
    }
    pending = (async () => {
      do {
        queued = false;
        controller = new AbortController();
        const current = controller;
        const timeout = setTimeout(() => current.abort(), 60000);
        try {
          const value = await load(current.signal);
          if (active && !queued) deliver(value);
        } catch (error) {
          if (active && !queued) fail(current.signal.aborted ? new Error("Refresh timed out.") :
            error instanceof Error ? error : new Error("Request failed."));
        } finally {
          clearTimeout(timeout);
          if (controller === current) controller = null;
        }
      } while (active && queued);
    })().finally(() => { pending = null; });
    return pending;
  }
  return { refresh, stop: () => { active = false; queued = false; controller?.abort(); } };
}

export function usePolling<T>(
  load: (signal: AbortSignal) => Promise<T>, deliver: (value: T) => void, fail: (error: Error) => void,
  interval: number, key = ""
) {
  const callbacks = useRef({load, deliver, fail});
  callbacks.current = {load, deliver, fail};
  const poller = useRef<ReturnType<typeof createPoller<T>> | null>(null);
  useEffect(() => {
    const current = createPoller(signal => callbacks.current.load(signal),
      value => callbacks.current.deliver(value), error => callbacks.current.fail(error));
    poller.current = current;
    const tick = () => { if (!document.hidden) void current.refresh(false); };
    const foreground = () => { if (!document.hidden) void current.refresh(); };
    void current.refresh();
    const timer = setInterval(tick, interval);
    document.addEventListener("visibilitychange", foreground);
    return () => {
      current.stop(); clearInterval(timer);
      document.removeEventListener("visibilitychange", foreground);
      if (poller.current === current) poller.current = null;
    };
  }, [interval, key]);
  return useCallback(() => poller.current?.refresh() ?? Promise.resolve(), []);
}
