import { afterEach, describe, expect, test, vi } from "vitest";
import { createTimedShopifyFetch } from "./shopify-http.server";

describe("Shopify HTTP timeout wrapper", () => {
  afterEach(() => vi.useRealTimers());

  test("passes successful requests through", async () => {
    const fetchImpl = vi.fn(async () => new Response("ok", { status: 200 }));
    const timedFetch = createTimedShopifyFetch(fetchImpl, 1000);

    const response = await timedFetch("https://shopify.test/admin/api");

    expect(response.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  test("aborts a stalled Shopify request at the configured deadline", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason ?? new Error("aborted")),
            { once: true },
          );
        }),
    );
    const timedFetch = createTimedShopifyFetch(fetchImpl, 2500);
    const pending = timedFetch("https://shopify.test/admin/oauth/access_token");
    const rejection = expect(pending).rejects.toMatchObject({
      name: "TimeoutError",
    });

    await vi.advanceTimersByTimeAsync(2500);

    await rejection;
  });

  test("preserves an upstream abort signal", async () => {
    const upstream = new AbortController();
    const fetchImpl = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason ?? new Error("aborted")),
            { once: true },
          );
        }),
    );
    const timedFetch = createTimedShopifyFetch(fetchImpl, 10_000);
    const pending = timedFetch("https://shopify.test/graphql", {
      signal: upstream.signal,
    });

    upstream.abort(new DOMException("caller cancelled", "AbortError"));

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  });
});
