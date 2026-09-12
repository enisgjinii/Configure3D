import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  merchantAccount: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock("../db.server", () => ({ default: prismaMock }));

import { ensureMerchantAccount, getBillingState } from "./merchant.server";

describe("merchant install lifecycle", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.CONFIGURE3D_DEV_BILLING_SHOPS;
  });

  test("reactivates a previously uninstalled merchant on reinstall", async () => {
    const existing = {
      shop: "reinstall.myshopify.com",
      status: "UNINSTALLED",
      uninstalledAt: new Date("2026-09-01T00:00:00Z"),
      lastSeenAt: new Date(),
      contactEmail: null,
    };
    prismaMock.merchantAccount.findUnique.mockResolvedValue(existing);
    prismaMock.merchantAccount.update.mockImplementation(async ({ data }) => ({
      ...existing,
      ...data,
    }));

    const result = await ensureMerchantAccount({ shop: existing.shop });

    expect(prismaMock.merchantAccount.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { shop: existing.shop },
        data: expect.objectContaining({
          status: "ACTIVE",
          uninstalledAt: null,
        }),
      }),
    );
    expect(result.status).toBe("ACTIVE");
    expect(result.uninstalledAt).toBeNull();
  });

  test("does not write on every request for a fresh active merchant", async () => {
    const existing = {
      shop: "active.myshopify.com",
      status: "ACTIVE",
      uninstalledAt: null,
      lastSeenAt: new Date(),
      contactEmail: "merchant@example.com",
    };
    prismaMock.merchantAccount.findUnique.mockResolvedValue(existing);

    const result = await ensureMerchantAccount({
      shop: existing.shop,
      email: existing.contactEmail,
    });

    expect(prismaMock.merchantAccount.update).not.toHaveBeenCalled();
    expect(result).toEqual(existing);
  });
  test("fails billing checks closed after five seconds without trusting a stored plan", async () => {
    vi.useFakeTimers();
    const existing = {
      shop: "billing-timeout.myshopify.com",
      status: "ACTIVE",
      planKey: "GROWTH",
      uninstalledAt: null,
      lastSeenAt: new Date(),
      contactEmail: null,
    };
    prismaMock.merchantAccount.findUnique.mockResolvedValue(existing);
    const check = vi.fn(() => new Promise(() => {}));

    const pending = getBillingState({
      billing: { check },
      shop: existing.shop,
    });
    await vi.advanceTimersByTimeAsync(5_000);
    const state = await pending;

    expect(state.active).toBe(false);
    expect(state.planKey).toBe("GROWTH");
    expect(state.billingError).toContain("timed out");
    expect(check).toHaveBeenCalledOnce();
  });

  test("development billing stores still bypass the Shopify billing round-trip", async () => {
    process.env.CONFIGURE3D_DEV_BILLING_SHOPS = "dev-billing.myshopify.com";
    const existing = {
      shop: "dev-billing.myshopify.com",
      status: "ACTIVE",
      planKey: "STARTER",
      uninstalledAt: null,
      lastSeenAt: new Date(),
      contactEmail: null,
    };
    prismaMock.merchantAccount.findUnique.mockResolvedValue(existing);
    const check = vi.fn();

    const state = await getBillingState({
      billing: { check },
      shop: existing.shop,
    });

    expect(state.active).toBe(true);
    expect(state.developmentAccess).toBe(true);
    expect(check).not.toHaveBeenCalled();
  });
});
