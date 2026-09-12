import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const appProxyMock = vi.hoisted(() => vi.fn());
const productParseMock = vi.hoisted(() => vi.fn((value) => value));
const compileMock = vi.hoisted(() => vi.fn(() => ({ compiled: true })));
const evaluateMock = vi.hoisted(() =>
  vi.fn(() => ({
    currency: "GBP",
    base: 100,
    lineBase: 100,
    extra: 25,
    total: 125,
  })),
);

const txMock = vi.hoisted(() => ({
  savedConfiguration: {
    count: vi.fn(),
    create: vi.fn(),
  },
}));

const prismaMock = vi.hoisted(() => ({
  configuratorProduct: {
    findUnique: vi.fn(),
  },
  merchantAccount: {
    findUnique: vi.fn(),
  },
  savedConfiguration: {
    findFirst: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock("../shopify.server", () => ({
  authenticate: {
    public: {
      appProxy: appProxyMock,
    },
  },
}));

vi.mock("../db.server", () => ({ default: prismaMock }));
vi.mock("../domain/product-graph", () => ({
  productGraphSchema: { parse: productParseMock },
}));
vi.mock("@configure3d/core/commerce", () => ({
  compileCommerceSnapshot: compileMock,
  evaluateCommerceSnapshot: evaluateMock,
}));

import { action } from "../routes/apps.configure3d.configurations";

const SHOP = "save-qa.myshopify.com";
const PRODUCT_ID = "gid://shopify/Product/123";

function request(body: unknown) {
  return new Request("https://example.test/apps/configure3d/configurations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

async function json(response: Response) {
  return (await response.json()) as Record<string, any>;
}

describe("saved configuration app-proxy route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CONFIGURE3D_DEV_BILLING_SHOPS = SHOP;
    appProxyMock.mockResolvedValue({
      session: { shop: SHOP },
      admin: { graphql: vi.fn() },
    });
    prismaMock.$transaction.mockImplementation(async (callback: any) =>
      callback(txMock),
    );
  });

  afterEach(() => {
    delete process.env.CONFIGURE3D_DEV_BILLING_SHOPS;
  });

  test("rejects requests when the app proxy has no installed app context", async () => {
    appProxyMock.mockResolvedValue({ session: null, admin: null });

    const response = await action({
      request: request({ intent: "load" }),
    } as any);
    expect(response.status).toBe(401);
    expect(await json(response)).toMatchObject({
      ok: false,
      error: "App is not installed.",
    });
  });

  test("rejects invalid public tokens before querying saved state", async () => {
    const response = await action({
      request: request({
        intent: "load",
        productId: PRODUCT_ID,
        publicId: "short",
      }),
    } as any);

    expect(response.status).toBe(400);
    expect(await json(response)).toMatchObject({
      ok: false,
      error: "Invalid saved configuration link.",
    });
    expect(prismaMock.savedConfiguration.findFirst).not.toHaveBeenCalled();
  });

  test("loads a valid saved configuration only for the same shop and product", async () => {
    const publicId = "abcdefghijklmnopqrstuv";
    prismaMock.configuratorProduct.findUnique.mockResolvedValue({ id: "cp_1" });
    prismaMock.savedConfiguration.findFirst.mockResolvedValue({
      state: { version: 1, state: { attributes: { size: "L" } } },
      pricing: { currency: "GBP", total: 125 },
      createdAt: new Date("2026-09-12T10:00:00Z"),
    });

    const response = await action({
      request: request({ intent: "load", productId: PRODUCT_ID, publicId }),
    } as any);
    const payload = await json(response);

    expect(response.status).toBe(200);
    expect(payload).toMatchObject({
      ok: true,
      configuration: { version: 1 },
      pricing: { currency: "GBP", total: 125 },
      createdAt: "2026-09-12T10:00:00.000Z",
    });
    expect(prismaMock.savedConfiguration.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          publicId,
          shop: SHOP,
          configuratorProductId: "cp_1",
        }),
      }),
    );
  });

  test("saves sanitized state against the active published version", async () => {
    prismaMock.configuratorProduct.findUnique.mockResolvedValue({
      id: "cp_1",
      activeVersionId: "v_1",
      activeVersion: { id: "v_1", graph: { id: "graph" } },
    });
    prismaMock.merchantAccount.findUnique.mockResolvedValue({
      status: "ACTIVE",
      planKey: "growth",
    });
    txMock.savedConfiguration.count.mockResolvedValue(0);
    txMock.savedConfiguration.create.mockResolvedValue({ id: "saved_1" });

    const response = await action({
      request: request({
        intent: "save",
        productId: PRODUCT_ID,
        state: {
          attributes: { size: "L", nested: { ignored: true } },
          dimensions: { width: "1200", bad: "not-a-number" },
          visibility: { door: true, invalid: "yes" },
          personalization: { name: "Ada" },
        },
        selection: {
          door: { visible: true, price: 25, finish: "oak" },
        },
      }),
    } as any);
    const payload = await json(response);

    expect(response.status).toBe(200);
    expect(payload.ok).toBe(true);
    expect(payload.publicId).toMatch(/^[A-Za-z0-9_-]{20,64}$/);
    expect(payload).toMatchObject({
      pricing: { currency: "GBP", total: 125 },
      usage: 1,
      limit: 5000,
    });
    expect(txMock.savedConfiguration.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          shop: SHOP,
          configuratorProductId: "cp_1",
          versionId: "v_1",
          state: expect.objectContaining({
            version: 1,
            state: expect.objectContaining({
              attributes: { size: "L" },
              dimensions: { width: 1200 },
              visibility: { door: true },
              personalization: { name: "Ada" },
            }),
          }),
        }),
      }),
    );
  });

  test("blocks persistent saves once the plan storage limit is reached", async () => {
    prismaMock.configuratorProduct.findUnique.mockResolvedValue({
      id: "cp_1",
      activeVersionId: "v_1",
      activeVersion: { id: "v_1", graph: { id: "graph" } },
    });
    prismaMock.merchantAccount.findUnique.mockResolvedValue({
      status: "ACTIVE",
      planKey: "starter",
    });
    txMock.savedConfiguration.count.mockResolvedValue(500);

    const response = await action({
      request: request({ intent: "save", productId: PRODUCT_ID, state: {} }),
    } as any);
    const payload = await json(response);

    expect(response.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(String(payload.error)).toContain("up to 500 saved configurations");
    expect(txMock.savedConfiguration.create).not.toHaveBeenCalled();
  });
});
