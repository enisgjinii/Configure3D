import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { loadAdminRouteData } from "../lib/admin-route-cache.server";
import { planFromKey } from "../saas/plans";

const EVENT_TYPES = new Set([
  "runtime_loaded",
  "model_loaded",
  "first_interaction",
  "configuration_shared",
  "add_to_cart",
  "runtime_error",
  "decision_lens_opened",
  "decision_lens_choice_previewed",
  "customer_choice_changed",
]);

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (request.method === "OPTIONS")
    return new Response(null, { status: 204, headers: corsHeaders });
  return Response.json({ ok: true }, { headers: corsHeaders });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const raw = await request.text();
    if (!raw || raw.length > 12_000)
      throw new Error("Invalid telemetry payload");
    const payload = JSON.parse(raw) as Record<string, unknown>;
    const shop = String(payload.shop ?? "")
      .trim()
      .toLowerCase();
    const shopifyProductId = String(payload.productId ?? "").trim();
    const eventType = String(payload.eventType ?? "").trim();
    const sessionId = String(payload.sessionId ?? "").slice(0, 80) || null;
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop))
      throw new Error("Invalid shop");
    if (!shopifyProductId.startsWith("gid://shopify/Product/"))
      throw new Error("Invalid product");
    if (!EVENT_TYPES.has(eventType)) throw new Error("Invalid event");

    const product = await prisma.configuratorProduct.findUnique({
      where: { shop_shopifyProductId: { shop, shopifyProductId } },
      select: { id: true },
    });
    if (!product)
      return Response.json(
        { ok: false },
        { status: 404, headers: corsHeaders },
      );

    const metadata =
      payload.metadata && typeof payload.metadata === "object"
        ? (payload.metadata as Prisma.InputJsonValue)
        : undefined;
    if (sessionId) {
      const duplicate = await prisma.runtimeEvent.findFirst({
        where: {
          shop,
          shopifyProductId,
          eventType,
          sessionId,
          createdAt: { gte: new Date(Date.now() - 10_000) },
        },
        select: { id: true },
      });
      if (duplicate)
        return Response.json(
          { ok: true, deduped: true },
          { headers: corsHeaders },
        );
    }
    await prisma.runtimeEvent.create({
      data: {
        shop,
        configuratorProductId: product.id,
        shopifyProductId,
        eventType,
        sessionId,
        metadata,
      },
    });

    try {
      await loadAdminRouteData(
        shop,
        "analytics-retention-cleanup",
        async () => {
          const account = await prisma.merchantAccount.findUnique({
            where: { shop },
            select: { planKey: true },
          });
          const retentionDays =
            planFromKey(account?.planKey ?? null)?.analyticsDays ?? 30;
          await prisma.runtimeEvent.deleteMany({
            where: {
              shop,
              createdAt: {
                lt: new Date(Date.now() - retentionDays * 86400000),
              },
            },
          });
          return true;
        },
        60 * 60_000,
      );
    } catch {
      // Retention is maintenance work and must never reject a valid telemetry event.
    }
    return Response.json({ ok: true }, { headers: corsHeaders });
  } catch {
    return Response.json({ ok: false }, { status: 400, headers: corsHeaders });
  }
};
