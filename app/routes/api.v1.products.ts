import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import {
  authenticateDeveloperRequest,
  developerApiHeaders,
} from "../saas/developer-platform.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await authenticateDeveloperRequest(request, "products:read");
  const products = await prisma.configuratorProduct.findMany({
    where: { shop, activeVersionId: { not: null } },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      title: true,
      shopifyProductId: true,
      shopifyHandle: true,
      activeVersionId: true,
      updatedAt: true,
      activeVersion: {
        select: { versionNumber: true, publishedAt: true },
      },
    },
    take: 250,
  });
  return Response.json(
    {
      data: products.map((product) => ({
        id: product.id,
        title: product.title,
        shopifyProductId: product.shopifyProductId,
        shopifyHandle: product.shopifyHandle,
        version: product.activeVersion?.versionNumber ?? null,
        publishedAt: product.activeVersion?.publishedAt?.toISOString() ?? null,
        updatedAt: product.updatedAt.toISOString(),
      })),
    },
    { headers: developerApiHeaders() },
  );
};
