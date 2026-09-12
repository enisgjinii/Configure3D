import { randomBytes } from "node:crypto";
import {
  assertPublishApprovalStateInTransaction,
  consumeApprovedApprovals,
  markApprovalsStaleForDraft,
} from "../../saas/approval.server";
import type { Prisma } from "@prisma/client";
import prisma from "../../db.server";
import {
  productGraphSchema,
  runQa,
  type ProductGraph,
} from "@configure3d/core";

function json(value: unknown): Prisma.InputJsonValue {
  return value as Prisma.InputJsonValue;
}

export async function getOrCreateConfiguratorProduct(input: {
  shop: string;
  shopifyProductId: string;
  shopifyHandle?: string | null;
  title: string;
  initialGraph: ProductGraph;
  actor?: string | null;
}) {
  const existing = await prisma.configuratorProduct.findUnique({
    where: {
      shop_shopifyProductId: {
        shop: input.shop,
        shopifyProductId: input.shopifyProductId,
      },
    },
    include: {
      versions: { orderBy: { versionNumber: "desc" }, take: 20 },
      activeVersion: true,
    },
  });
  if (existing) {
    if (
      existing.title !== input.title ||
      existing.shopifyHandle !== input.shopifyHandle
    ) {
      return prisma.configuratorProduct.update({
        where: { id: existing.id },
        data: {
          title: input.title,
          shopifyHandle: input.shopifyHandle ?? null,
        },
        include: {
          versions: { orderBy: { versionNumber: "desc" }, take: 20 },
          activeVersion: true,
        },
      });
    }
    return existing;
  }

  const qa = runQa(input.initialGraph);
  return prisma.$transaction(async (tx) => {
    const product = await tx.configuratorProduct.create({
      data: {
        shop: input.shop,
        shopifyProductId: input.shopifyProductId,
        shopifyHandle: input.shopifyHandle ?? null,
        title: input.title,
      },
    });
    const draft = await tx.configurationVersion.create({
      data: {
        configuratorProductId: product.id,
        versionNumber: 1,
        stage: "DRAFT",
        graph: json(input.initialGraph),
        modelReport: input.initialGraph.model.report
          ? json(input.initialGraph.model.report)
          : undefined,
        qaReport: json(qa),
        createdBy: input.actor ?? null,
        changeSummary: "Initial product graph",
      },
    });
    await tx.auditLog.create({
      data: {
        shop: input.shop,
        actor: input.actor ?? null,
        action: "product_graph.created",
        entityType: "ConfiguratorProduct",
        entityId: product.id,
        after: json({
          versionId: draft.id,
          versionNumber: draft.versionNumber,
        }),
      },
    });
    return tx.configuratorProduct.findUniqueOrThrow({
      where: { id: product.id },
      include: {
        versions: { orderBy: { versionNumber: "desc" }, take: 20 },
        activeVersion: true,
      },
    });
  });
}

export async function getConfiguratorProductForShop(id: string, shop: string) {
  return prisma.configuratorProduct.findFirst({
    where: { id, shop },
    include: {
      versions: { orderBy: { versionNumber: "desc" }, take: 30 },
      activeVersion: true,
      modelAssets: { orderBy: { createdAt: "desc" }, take: 10 },
    },
  });
}

export function latestDraft(
  product: Awaited<ReturnType<typeof getConfiguratorProductForShop>>,
) {
  return product?.versions.find((version) => version.stage === "DRAFT") ?? null;
}

export async function saveDraftGraph(input: {
  productId: string;
  shop: string;
  graph: ProductGraph;
  actor?: string | null;
  summary?: string;
}) {
  const parsed = productGraphSchema.parse(input.graph) as ProductGraph;
  const qa = runQa(parsed);
  return prisma.$transaction(async (tx) => {
    const product = await tx.configuratorProduct.findFirst({
      where: { id: input.productId, shop: input.shop },
    });
    if (!product)
      throw new Response("Configurator product not found", { status: 404 });
    let draft = await tx.configurationVersion.findFirst({
      where: { configuratorProductId: product.id, stage: "DRAFT" },
      orderBy: { versionNumber: "desc" },
    });
    if (!draft) {
      const latest = await tx.configurationVersion.findFirst({
        where: { configuratorProductId: product.id },
        orderBy: { versionNumber: "desc" },
      });
      draft = await tx.configurationVersion.create({
        data: {
          configuratorProductId: product.id,
          versionNumber: (latest?.versionNumber ?? 0) + 1,
          stage: "DRAFT",
          graph: json(parsed),
          modelReport: parsed.model.report
            ? json(parsed.model.report)
            : undefined,
          qaReport: json(qa),
          createdBy: input.actor ?? null,
          changeSummary: input.summary ?? "New draft",
        },
      });
    } else {
      const before = draft.graph;
      draft = await tx.configurationVersion.update({
        where: { id: draft.id },
        data: {
          graph: json(parsed),
          modelReport: parsed.model.report
            ? json(parsed.model.report)
            : undefined,
          qaReport: json(qa),
          changeSummary: input.summary ?? "Draft updated",
        },
      });
      await tx.auditLog.create({
        data: {
          shop: input.shop,
          actor: input.actor ?? null,
          action: "product_graph.updated",
          entityType: "ConfigurationVersion",
          entityId: draft.id,
          before: before as Prisma.InputJsonValue,
          after: json(parsed),
        },
      });
    }
    await markApprovalsStaleForDraft(tx, {
      versionId: draft.id,
      graph: parsed,
    });
    return { draft, qa };
  });
}

export async function publishDraft(input: {
  productId: string;
  shop: string;
  actor?: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const product = await tx.configuratorProduct.findFirst({
      where: { id: input.productId, shop: input.shop },
    });
    if (!product)
      throw new Response("Configurator product not found", { status: 404 });
    const draft = await tx.configurationVersion.findFirst({
      where: { configuratorProductId: product.id, stage: "DRAFT" },
      orderBy: { versionNumber: "desc" },
    });
    if (!draft) throw new Response("No draft available", { status: 409 });
    const graph = productGraphSchema.parse(draft.graph) as ProductGraph;
    const qa = runQa(graph);
    if (!qa.valid)
      return { ok: false as const, qa, production: null, nextDraft: draft };

    await assertPublishApprovalStateInTransaction(tx, {
      shop: input.shop,
      productId: product.id,
      versionId: draft.id,
      graph,
    });

    await tx.merchantBackup.create({
      data: {
        shop: input.shop,
        configuratorProductId: product.id,
        reason: "pre-publish",
        snapshot: draft.graph as Prisma.InputJsonValue,
      },
    });
    const staleBackups = await tx.merchantBackup.findMany({
      where: { shop: input.shop, configuratorProductId: product.id },
      orderBy: { createdAt: "desc" },
      skip: 50,
      select: { id: true },
    });
    if (staleBackups.length) {
      await tx.merchantBackup.deleteMany({
        where: { id: { in: staleBackups.map((item) => item.id) } },
      });
    }

    const production = await tx.configurationVersion.update({
      where: { id: draft.id },
      data: {
        stage: "PRODUCTION",
        publishedAt: new Date(),
        qaReport: json(qa),
        changeSummary: "Published to production",
      },
    });
    const nextDraft = await tx.configurationVersion.create({
      data: {
        configuratorProductId: product.id,
        versionNumber: draft.versionNumber + 1,
        stage: "DRAFT",
        graph: draft.graph as Prisma.InputJsonValue,
        modelReport: draft.modelReport as Prisma.InputJsonValue | undefined,
        compiledRules: draft.compiledRules as Prisma.InputJsonValue | undefined,
        pricingSnapshot: draft.pricingSnapshot as
          Prisma.InputJsonValue | undefined,
        qaReport: json(qa),
        createdBy: input.actor ?? null,
        changeSummary: `Draft created from production v${draft.versionNumber}`,
      },
    });
    await tx.configuratorProduct.update({
      where: { id: product.id },
      data: { activeVersionId: production.id },
    });
    await consumeApprovedApprovals(tx, draft.id);
    await tx.auditLog.create({
      data: {
        shop: input.shop,
        actor: input.actor ?? null,
        action: "product_graph.published",
        entityType: "ConfigurationVersion",
        entityId: production.id,
        after: json({
          versionNumber: production.versionNumber,
          nextDraftId: nextDraft.id,
        }),
      },
    });
    return { ok: true as const, qa, production, nextDraft };
  });
}

export async function rollbackToVersion(input: {
  productId: string;
  versionId: string;
  shop: string;
  actor?: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const source = await tx.configurationVersion.findFirst({
      where: {
        id: input.versionId,
        configuratorProduct: { id: input.productId, shop: input.shop },
      },
    });
    if (!source) throw new Response("Version not found", { status: 404 });
    await tx.merchantBackup.create({
      data: {
        shop: input.shop,
        configuratorProductId: input.productId,
        reason: `pre-rollback-from-v${source.versionNumber}`,
        snapshot: source.graph as Prisma.InputJsonValue,
      },
    });
    const latest = await tx.configurationVersion.findFirst({
      where: { configuratorProductId: input.productId },
      orderBy: { versionNumber: "desc" },
    });
    await tx.configurationVersion.updateMany({
      where: { configuratorProductId: input.productId, stage: "DRAFT" },
      data: { stage: "ARCHIVED" },
    });
    const draft = await tx.configurationVersion.create({
      data: {
        configuratorProductId: input.productId,
        versionNumber: (latest?.versionNumber ?? 0) + 1,
        stage: "DRAFT",
        graph: source.graph as Prisma.InputJsonValue,
        modelReport: source.modelReport as Prisma.InputJsonValue | undefined,
        compiledRules: source.compiledRules as
          Prisma.InputJsonValue | undefined,
        pricingSnapshot: source.pricingSnapshot as
          Prisma.InputJsonValue | undefined,
        qaReport: source.qaReport as Prisma.InputJsonValue | undefined,
        createdBy: input.actor ?? null,
        changeSummary: `Restored from v${source.versionNumber}`,
      },
    });
    return draft;
  });
}

export function createPublicConfigurationId() {
  return randomBytes(6).toString("base64url");
}
