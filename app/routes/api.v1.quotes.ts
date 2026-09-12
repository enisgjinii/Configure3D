import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import {
  authenticateDeveloperRequest,
  developerApiHeaders,
} from "../saas/developer-platform.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await authenticateDeveloperRequest(request, "quotes:read");
  const quotes = await prisma.quoteRequest.findMany({
    where: { shop },
    orderBy: { updatedAt: "desc" },
    take: 250,
    select: {
      id: true,
      publicId: true,
      configuratorProductId: true,
      status: true,
      currency: true,
      subtotal: true,
      total: true,
      expiresAt: true,
      convertedAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  return Response.json(
    {
      data: quotes.map((quote) => ({
        ...quote,
        expiresAt: quote.expiresAt?.toISOString() ?? null,
        convertedAt: quote.convertedAt?.toISOString() ?? null,
        createdAt: quote.createdAt.toISOString(),
        updatedAt: quote.updatedAt.toISOString(),
      })),
    },
    { headers: developerApiHeaders() },
  );
};
