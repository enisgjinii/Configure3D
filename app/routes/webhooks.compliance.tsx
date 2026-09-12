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
      // Shopify sends this after uninstall. Remove any remaining app session
      // records for the shop. Product metafields/files live in Shopify and are
      // controlled by the merchant/store lifecycle.
      await db.$transaction([
        db.developerWebhookEndpoint.deleteMany({ where: { shop } }),
        db.developerApiKey.deleteMany({ where: { shop } }),
        db.runtimeEvent.deleteMany({ where: { shop } }),
        db.quoteRequest.deleteMany({ where: { shop } }),
        db.merchantBackup.deleteMany({ where: { shop } }),
        db.savedConfiguration.deleteMany({ where: { shop } }),
        db.auditLog.deleteMany({ where: { shop } }),
        db.materialPreset.deleteMany({ where: { shop } }),
        db.approvalRequest.deleteMany({ where: { shop } }),
        db.configuratorProduct.deleteMany({ where: { shop } }),
        db.teamMember.deleteMany({ where: { shop } }),
        db.merchantAccount.deleteMany({ where: { shop } }),
        db.session.deleteMany({ where: { shop } }),
      ]);
      break;

    default:
      console.warn(
        `Configure3D received unexpected compliance topic ${topic} for ${shop}`,
      );
  }

  return new Response(null, { status: 200 });
};
