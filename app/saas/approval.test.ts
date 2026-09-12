import type { Prisma } from "@prisma/client";
import type { ProductGraph } from "@configure3d/core";
import { describe, expect, test, vi } from "vitest";
import {
  assertPublishApprovalStateInTransaction,
  canReviewApproval,
  graphFingerprint,
} from "./approval.server";

function graph(name = "Chair") {
  return {
    product: { id: "product-1", name },
    model: { sourceUrl: "https://example.com/model.glb" },
    components: [],
    materials: [],
    attributes: [],
    rules: [],
    pricing: { currency: "USD", basePrice: 100 },
  } as unknown as ProductGraph;
}

function txWithRequests(requests: Array<Record<string, unknown>>) {
  const update = vi.fn(async (args: unknown) => args);
  const findMany = vi.fn(async () => requests);
  const tx = {
    approvalRequest: { findMany, update },
  } as unknown as Prisma.TransactionClient;
  return { tx, update, findMany };
}

describe("approval fingerprints", () => {
  test("is deterministic for equivalent object key order", () => {
    const first = graphFingerprint({
      product: { id: "p", name: "Desk" },
      rules: [],
    } as unknown as ProductGraph);
    const second = graphFingerprint({
      rules: [],
      product: { name: "Desk", id: "p" },
    } as unknown as ProductGraph);
    expect(first).toBe(second);
  });

  test("changes when product logic changes", () => {
    expect(graphFingerprint(graph("Chair"))).not.toBe(
      graphFingerprint(graph("Table")),
    );
  });
});

describe("approval reviewer permissions", () => {
  test("Pricing can approve pricing but not publish", () => {
    expect(canReviewApproval("PRICING", "PRICING")).toBe(true);
    expect(canReviewApproval("PRICING", "PUBLISH")).toBe(false);
  });

  test("Owner can approve both review types", () => {
    expect(canReviewApproval("OWNER", "PRICING")).toBe(true);
    expect(canReviewApproval("OWNER", "PUBLISH")).toBe(true);
  });
});

describe("atomic publish approval gate", () => {
  test("allows publishing when there are no requested gates", async () => {
    const { tx } = txWithRequests([]);
    await expect(
      assertPublishApprovalStateInTransaction(tx, {
        shop: "test.myshopify.com",
        productId: "p1",
        versionId: "v1",
        graph: graph(),
      }),
    ).resolves.toMatchObject({ gatedKinds: [] });
  });

  test("blocks a pending approval for the current graph", async () => {
    const current = graph();
    const { tx } = txWithRequests([
      {
        id: "a1",
        kind: "PUBLISH",
        status: "PENDING",
        graphHash: graphFingerprint(current),
        createdAt: new Date(),
      },
    ]);
    await expect(
      assertPublishApprovalStateInTransaction(tx, {
        shop: "test.myshopify.com",
        productId: "p1",
        versionId: "v1",
        graph: current,
      }),
    ).rejects.toThrow("waiting for review");
  });

  test("accepts an approved request for the exact graph", async () => {
    const current = graph();
    const { tx } = txWithRequests([
      {
        id: "a1",
        kind: "PUBLISH",
        status: "APPROVED",
        graphHash: graphFingerprint(current),
        createdAt: new Date(),
      },
    ]);
    await expect(
      assertPublishApprovalStateInTransaction(tx, {
        shop: "test.myshopify.com",
        productId: "p1",
        versionId: "v1",
        graph: current,
      }),
    ).resolves.toMatchObject({ gatedKinds: ["PUBLISH"] });
  });

  test("marks an old approval stale when the graph changes", async () => {
    const approvedGraph = graph("Chair");
    const currentGraph = graph("Table");
    const { tx, update } = txWithRequests([
      {
        id: "a1",
        kind: "PRICING",
        status: "APPROVED",
        graphHash: graphFingerprint(approvedGraph),
        createdAt: new Date(),
      },
    ]);
    await expect(
      assertPublishApprovalStateInTransaction(tx, {
        shop: "test.myshopify.com",
        productId: "p1",
        versionId: "v1",
        graph: currentGraph,
      }),
    ).rejects.toThrow("stale because the draft changed");
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "a1" },
        data: expect.objectContaining({ status: "STALE" }),
      }),
    );
  });
});
