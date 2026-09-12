import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await requireTeamPermission(session, "account:export");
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
    developerApiKeys,
    developerWebhooks,
    developerWebhookDeliveries,
    teamMembers,
    approvalRequests,
    organizationMembership,
    sharedLibraryItems,
    libraryImports,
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
    prisma.developerApiKey.findMany({
      where: { shop },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        scopes: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.developerWebhookEndpoint.findMany({
      where: { shop },
      select: {
        id: true,
        name: true,
        url: true,
        events: true,
        active: true,
        failureCount: true,
        lastDeliveryAt: true,
        lastStatus: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.developerWebhookDelivery.findMany({
      where: { endpoint: { shop } },
      orderBy: { createdAt: "desc" },
      take: 1000,
      select: {
        id: true,
        endpointId: true,
        eventType: true,
        status: true,
        attempts: true,
        responseStatus: true,
        error: true,
        createdAt: true,
        deliveredAt: true,
      },
    }),
    prisma.teamMember.findMany({
      where: { shop },
      select: {
        id: true,
        shopifyUserId: true,
        email: true,
        firstName: true,
        lastName: true,
        role: true,
        accountOwner: true,
        collaborator: true,
        lastSeenAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.approvalRequest.findMany({
      where: { shop },
      orderBy: { createdAt: "desc" },
      take: 5000,
    }),
    prisma.organizationStore.findUnique({
      where: { shop },
      select: {
        id: true,
        organizationId: true,
        shop: true,
        label: true,
        joinedByLabel: true,
        joinedAt: true,
        organization: {
          select: { id: true, name: true, ownerShop: true, createdAt: true },
        },
      },
    }),
    prisma.sharedLibraryItem.findMany({
      where: { sourceShop: shop },
      orderBy: { createdAt: "desc" },
      take: 5000,
      select: {
        id: true,
        organizationId: true,
        kind: true,
        name: true,
        description: true,
        sourceEntityId: true,
        snapshot: true,
        approvedByLabel: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.libraryImport.findMany({
      where: { destinationShop: shop },
      orderBy: { createdAt: "desc" },
      take: 5000,
      select: {
        id: true,
        organizationId: true,
        sharedLibraryItemId: true,
        destinationEntityType: true,
        destinationEntityId: true,
        importedByLabel: true,
        createdAt: true,
      },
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
        developerApiKeys,
        developerWebhooks,
        developerWebhookDeliveries,
        teamMembers,
        approvalRequests,
        organizationMembership,
        sharedLibraryItems,
        libraryImports,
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
