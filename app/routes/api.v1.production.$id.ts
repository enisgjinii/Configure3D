import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { productGraphSchema, type ProductGraph } from "../domain/product-graph";
import { buildBom } from "../saas/bom";
import {
  authenticateDeveloperRequest,
  developerApiHeaders,
} from "../saas/developer-platform.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { shop } = await authenticateDeveloperRequest(
    request,
    "production:read",
  );
  const product = await prisma.configuratorProduct.findFirst({
    where: { id: params.id ?? "", shop, activeVersionId: { not: null } },
    select: {
      id: true,
      title: true,
      activeVersion: { select: { versionNumber: true, graph: true } },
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
        productId: product.id,
        title: product.title,
        version: product.activeVersion.versionNumber,
        bom: buildBom(graph),
      },
    },
    { headers: developerApiHeaders() },
  );
};
