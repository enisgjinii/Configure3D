import { afterEach, describe, expect, test, vi } from "vitest";
import { withAdminAuthDeadline } from "./admin-auth-deadline.server";

describe("admin auth deadline", () => {
  afterEach(() => vi.useRealTimers());

  test("returns a completed Shopify auth context unchanged", async () => {
    const context = { session: { shop: "test.myshopify.com" } };
    await expect(
      withAdminAuthDeadline(Promise.resolve(context), 1000),
    ).resolves.toBe(context);
  });

  test("returns a recoverable 503 instead of waiting forever", async () => {
    vi.useFakeTimers();
    const pending = withAdminAuthDeadline(new Promise(() => {}), 3000);
    const rejection = expect(pending).rejects.toMatchObject({ status: 503 });

    await vi.advanceTimersByTimeAsync(3000);

    await rejection;
  });
});
