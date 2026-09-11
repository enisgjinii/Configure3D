import prisma from "../../db.server";
import {
  modelReportSchema,
  productGraphSchema,
  type ModelReport,
  type ProductGraph,
} from "@configure3d/core";
import { legacyConfigToGraph } from "./legacy";
import {
  getConfiguratorProductForShop,
  getOrCreateConfiguratorProduct,
  latestDraft,
  saveDraftGraph,
} from "./repository.server";

export function parseModelReport(value: string): ModelReport | null {
  if (!value || value === "null") return null;
  const parsed = modelReportSchema.safeParse(JSON.parse(value));
  if (!parsed.success) throw parsed.error;
  return parsed.data as ModelReport;
}

type SyncStudioModelInput = {
  shop: string;
  productId: string;
  productTitle: string;
  productHandle: string | null;
  currency: string;
  modelId: string | null;
  modelUrl: string;
  modelFilename: string | null;
  legacyConfig: Parameters<typeof legacyConfigToGraph>[0]["config"];
  modelReport: ModelReport | null;
};

export async function syncStudioModelAnalysis(input: SyncStudioModelInput) {
  const initialGraph = legacyConfigToGraph({
    productId: input.productId,
    productName: input.productTitle,
    currency: input.currency,
    modelUrl: input.modelUrl,
    config: input.legacyConfig,
  });
  initialGraph.model.originalFilename = input.modelFilename;
  if (input.modelReport) initialGraph.model.report = input.modelReport;

  const configured = await getOrCreateConfiguratorProduct({
    shop: input.shop,
    shopifyProductId: input.productId,
    shopifyHandle: input.productHandle,
    title: input.productTitle,
    initialGraph,
    actor: input.shop,
  });

  const stored = await getConfiguratorProductForShop(configured.id, input.shop);
  const draft = latestDraft(stored);
  if (draft) {
    const graph = productGraphSchema.parse(draft.graph) as ProductGraph;
    graph.model.sourceUrl = input.modelUrl;
    graph.model.originalFilename =
      input.modelFilename ?? graph.model.originalFilename ?? null;
    if (input.modelReport) graph.model.report = input.modelReport;

    await saveDraftGraph({
      productId: configured.id,
      shop: input.shop,
      graph,
      actor: input.shop,
      summary: "3D model analysis synced from Studio",
    });
  }

  const existingAsset = await prisma.modelAsset.findFirst({
    where: {
      configuratorProductId: configured.id,
      ...(input.modelId
        ? { shopifyFileId: input.modelId }
        : { sourceUrl: input.modelUrl }),
    },
  });
  const assetData = {
    shopifyFileId: input.modelId,
    sourceUrl: input.modelUrl,
    originalFilename:
      input.modelFilename ||
      input.modelUrl.split("/").pop()?.split("?")[0] ||
      "model.glb",
    sizeBytes: input.modelReport?.fileSizeBytes
      ? Math.min(Math.round(input.modelReport.fileSizeBytes), 2147483647)
      : undefined,
    status: "READY",
    report: input.modelReport
      ? JSON.parse(JSON.stringify(input.modelReport))
      : undefined,
  };

  if (existingAsset) {
    await prisma.modelAsset.update({
      where: { id: existingAsset.id },
      data: assetData,
    });
  } else {
    await prisma.modelAsset.create({
      data: { configuratorProductId: configured.id, ...assetData },
    });
  }

  return configured;
}
