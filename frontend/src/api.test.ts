import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "./api";

describe("concurrent resource requests", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("returns mount arrays to every caller while the same query is pending", async () => {
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    const mounts = [{ id: "media", path: "/mnt/media", available: true }];
    const NativeRequest = globalThis.Request;
    vi.stubGlobal("Request", class extends NativeRequest {
      constructor(input: RequestInfo | URL, init?: RequestInit) {
        super(typeof input === "string" && input.startsWith("/") ? "http://localhost" + input : input, init);
      }
    });
    vi.stubGlobal("fetch", vi.fn(async () => {
      await pending;
      return new Response(JSON.stringify(mounts), { headers: { "Content-Type": "application/json" } });
    }));
    const requests = Array.from({ length: 4 }, () => apiRequest<typeof mounts>("mounts"));
    release();
    expect(await Promise.all(requests)).toEqual([mounts, mounts, mounts, mounts]);
  });
});
