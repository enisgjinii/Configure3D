import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const [
    account,
    products,
    materials,
    savedConfigurations,
    auditLogs,
    runtimeEvents,
    quotes,
    backups,
  ] = await Promise.all([
    prisma.merchantAccount.findUnique({ where: { shop } }),
    prisma.configuratorProduct.findMany({
      where: { shop },
      include: { versions: true, modelAssets: true },
    }),
    prisma.materialPreset.findMany({ where: { shop } }),
    prisma.savedConfiguration.findMany({ where: { shop } }),
    prisma.auditLog.findMany({
      where: { shop },
      orderBy: { createdAt: "desc" },
      take: 5000,
    }),
    prisma.runtimeEvent.findMany({
      where: { shop },
      orderBy: { createdAt: "desc" },
      take: 10000,
    }),
    prisma.quoteRequest.findMany({ where: { shop } }),
    prisma.merchantBackup.findMany({
      where: { shop },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);
  return new Response(
    JSON.stringify(
      {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        shop,
        account,
        products,
        materials,
        savedConfigurations,
        auditLogs,
        runtimeEvents,
        quotes,
        backups,
      },
      null,
      2,
    ),
    {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="configure3d-${shop.replace(/[^a-z0-9]+/g, "-")}-export.json"`,
        "Cache-Control": "no-store",
      },
    },
  );
};
