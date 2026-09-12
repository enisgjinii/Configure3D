import { beforeEach, describe, expect, test, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  merchantAccount: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock("../db.server", () => ({ default: prismaMock }));

import { ensureMerchantAccount } from "./merchant.server";

describe("merchant install lifecycle", () => {
  beforeEach(() => vi.clearAllMocks());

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
});
