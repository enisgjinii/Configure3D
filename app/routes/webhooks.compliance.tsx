import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);

  switch (topic) {
    case "CUSTOMERS_DATA_REQUEST":
      // Configure3D does not request or persist protected customer/order data.
      // The verified request is acknowledged with a 200 response.
      break;

    case "CUSTOMERS_REDACT":
      // Configure3D does not persist customer records, so there is no
      // customer-scoped data to redact in the application database.
      break;

    case "SHOP_REDACT":
      // Shopify sends this after uninstall. Remove any remaining app session
      // records for the shop. Product metafields/files live in Shopify and are
      // controlled by the merchant/store lifecycle.
      await db.session.deleteMany({ where: { shop } });
      break;

    default:
      console.warn(`Configure3D received unexpected compliance topic ${topic} for ${shop}`);
  }

  return new Response(null, { status: 200 });
};
