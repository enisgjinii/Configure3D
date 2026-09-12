import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  switch (topic) {
    case "CUSTOMERS_DATA_REQUEST": {
      // Quote contacts can be entered manually by the merchant. The verified
      // request is acknowledged; no Shopify customer profile/order data is stored.
      const email = String((payload as any)?.customer?.email ?? "").trim();
      if (email) {
        const quoteCount = await db.quoteRequest.count({
          where: { shop, customerEmail: email },
        });
        console.log(
          `Configure3D customer data request for ${shop}: ${quoteCount} matching quote contacts`,
        );
      }
      break;
    }

    case "CUSTOMERS_REDACT": {
      const email = String((payload as any)?.customer?.email ?? "").trim();
      if (email) {
        await db.quoteRequest.updateMany({
          where: { shop, customerEmail: email },
          data: {
            customerEmail: null,
            customerLabel: null,
            notes: null,
            internalNotes: null,
          },
        });
      }
      break;
    }

    case "SHOP_REDACT":
      // Shopify sends this after uninstall. Remove only this shop's footprint.
      // If it owned a multi-store organization, transfer ownership to another
      // explicit member when possible instead of deleting other stores' data.
      await db.$transaction(async (tx) => {
        const membership = await tx.organizationStore.findUnique({
          where: { shop },
          include: {
            organization: {
              include: { stores: { orderBy: { joinedAt: "asc" } } },
            },
          },
        });
        if (membership) {
          const organization = membership.organization;
          const replacement = organization.stores.find(
            (store) => store.shop !== shop,
          );
          if (organization.ownerShop === shop && replacement) {
            await tx.organization.update({
              where: { id: organization.id },
              data: { ownerShop: replacement.shop },
            });
          }
          await tx.organizationInvite.deleteMany({
            where: {
              organizationId: organization.id,
              OR: [{ createdByShop: shop }, { usedByShop: shop }],
            },
          });
          await tx.libraryImport.deleteMany({
            where: { destinationShop: shop },
          });
          await tx.sharedLibraryItem.deleteMany({
            where: { sourceShop: shop },
          });
          await tx.organizationStore.delete({ where: { id: membership.id } });
          if (organization.ownerShop === shop && !replacement) {
            await tx.organization.delete({ where: { id: organization.id } });
          }
        }
        await tx.developerWebhookEndpoint.deleteMany({ where: { shop } });
        await tx.developerApiKey.deleteMany({ where: { shop } });
        await tx.runtimeEvent.deleteMany({ where: { shop } });
        await tx.quoteRequest.deleteMany({ where: { shop } });
        await tx.merchantBackup.deleteMany({ where: { shop } });
        await tx.savedConfiguration.deleteMany({ where: { shop } });
        await tx.auditLog.deleteMany({ where: { shop } });
        await tx.materialPreset.deleteMany({ where: { shop } });
        await tx.approvalRequest.deleteMany({ where: { shop } });
        await tx.configuratorProduct.deleteMany({ where: { shop } });
        await tx.teamMember.deleteMany({ where: { shop } });
        await tx.merchantAccount.deleteMany({ where: { shop } });
        await tx.session.deleteMany({ where: { shop } });
      });
      break;

    default:
      console.warn(
        `Configure3D received unexpected compliance topic ${topic} for ${shop}`,
      );
  }

  return new Response(null, { status: 200 });
};
