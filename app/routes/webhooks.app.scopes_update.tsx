import type { ActionFunctionArgs } from "react-router";
import db from "../db.server";
import { authenticate } from "../shopify.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { payload, session, topic, shop } = await authenticate.webhook(request);
  const current = Array.isArray(payload.current)
    ? payload.current.filter(
        (scope): scope is string => typeof scope === "string",
      )
    : [];

  if (session) {
    // Scope updates can arrive after a session was rotated, expired, or removed.
    // updateMany keeps the webhook idempotent and avoids failing Shopify delivery
    // just because there is no matching local session left to update.
    await db.session.updateMany({
      where: { id: session.id },
      data: { scope: current.join(",") },
    });
  }

  console.info("Configure3D webhook processed", {
    topic,
    shop,
    scopeCount: current.length,
    sessionMatched: Boolean(session),
  });
  return new Response(null, { status: 200 });
};
