import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { productGraphSchema, type ProductGraph } from "../domain/product-graph";
import {
  authenticateDeveloperRequest,
  developerApiHeaders,
} from "../saas/developer-platform.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { shop } = await authenticateDeveloperRequest(request, "products:read");
  const id = params.id ?? "";
  const product = await prisma.configuratorProduct.findFirst({
    where: { id, shop, activeVersionId: { not: null } },
    select: {
      id: true,
      title: true,
      shopifyProductId: true,
      shopifyHandle: true,
      updatedAt: true,
      activeVersion: {
        select: { versionNumber: true, publishedAt: true, graph: true },
      },
    },
  });
  if (!product?.activeVersion) {
    return Response.json(
      {
        error: "not_found",
        message: "Published configurator product not found.",
      },
      { status: 404, headers: developerApiHeaders() },
    );
  }
  const graph = productGraphSchema.parse(
    product.activeVersion.graph,
  ) as ProductGraph;
  return Response.json(
    {
      data: {
        id: product.id,
        title: product.title,
        shopifyProductId: product.shopifyProductId,
        shopifyHandle: product.shopifyHandle,
        version: product.activeVersion.versionNumber,
        publishedAt: product.activeVersion.publishedAt?.toISOString() ?? null,
        updatedAt: product.updatedAt.toISOString(),
        graph,
      },
    },
    { headers: developerApiHeaders() },
  );
};
