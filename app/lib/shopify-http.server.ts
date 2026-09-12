export const SHOPIFY_HTTP_TIMEOUT_MS = 10_000;

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export function createTimedShopifyFetch(
  fetchImpl: FetchLike = globalThis.fetch,
  timeoutMs = SHOPIFY_HTTP_TIMEOUT_MS,
): FetchLike {
  return async (input, init = {}) => {
    const controller = new AbortController();
    const upstreamSignal = init.signal;
    const abortFromUpstream = () =>
      controller.abort(upstreamSignal?.reason ?? new Error("Request aborted"));

    if (upstreamSignal?.aborted) abortFromUpstream();
    else
      upstreamSignal?.addEventListener("abort", abortFromUpstream, {
        once: true,
      });

    const timer = setTimeout(() => {
      controller.abort(
        new DOMException(
          `Shopify HTTP request exceeded ${timeoutMs}ms`,
          "TimeoutError",
        ),
      );
    }, timeoutMs);

    try {
      return await fetchImpl(input, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      upstreamSignal?.removeEventListener("abort", abortFromUpstream);
    }
  };
}
