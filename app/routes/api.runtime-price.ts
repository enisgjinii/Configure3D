import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  compileCommerceSnapshot,
  evaluateCommerceSnapshot,
} from "@configure3d/core/commerce";
import { createDefaultConfigurationState } from "@configure3d/core/decision-intelligence";
import { evaluateRules } from "@configure3d/core/rules";
import type { ConfigurationState, ProductGraph } from "@configure3d/core/types";
import prisma from "../db.server";
import { productGraphSchema } from "../domain/product-graph";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
};

const graphCache = new Map<
  string,
  { expiresAt: number; graph: ProductGraph }
>();

function safeKey(value: string) {
  return (
    value.length > 0 &&
    value.length <= 120 &&
    value !== "__proto__" &&
    value !== "constructor" &&
    value !== "prototype" &&
    /^[A-Za-z0-9_.:-]+$/.test(value)
  );
}

function scalar(value: unknown): string | number | boolean | null | undefined {
  if (value === null) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number")
    return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") return value.slice(0, 500);
  return undefined;
}

function scalarRecord(value: unknown) {
  const output: Record<string, string | number | boolean | null> = {};
  if (!value || typeof value !== "object" || Array.isArray(value))
    return output;
  for (const [key, raw] of Object.entries(
    value as Record<string, unknown>,
  ).slice(0, 60)) {
    if (!safeKey(key)) continue;
    const clean = scalar(raw);
    if (clean !== undefined) output[key] = clean;
  }
  return output;
}

function stringRecord(value: unknown) {
  const output: Record<string, string | null> = {};
  if (!value || typeof value !== "object" || Array.isArray(value))
    return output;
  for (const [key, raw] of Object.entries(
    value as Record<string, unknown>,
  ).slice(0, 60)) {
    if (!safeKey(key)) continue;
    if (raw === null) output[key] = null;
    else if (typeof raw === "string") output[key] = raw.slice(0, 200);
  }
  return output;
}

function numberRecord(value: unknown) {
  const output: Record<string, number> = {};
  if (!value || typeof value !== "object" || Array.isArray(value))
    return output;
  for (const [key, raw] of Object.entries(
    value as Record<string, unknown>,
  ).slice(0, 60)) {
    if (!safeKey(key)) continue;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) output[key] = parsed;
  }
  return output;
}

function booleanRecord(value: unknown) {
  const output: Record<string, boolean> = {};
  if (!value || typeof value !== "object" || Array.isArray(value))
    return output;
  for (const [key, raw] of Object.entries(
    value as Record<string, unknown>,
  ).slice(0, 100)) {
    if (!safeKey(key) || typeof raw !== "boolean") continue;
    output[key] = raw;
  }
  return output;
}

async function loadGraph(shop: string, shopifyProductId: string) {
  const key = `${shop}:${shopifyProductId}`;
  const cached = graphCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.graph;
  const product = await prisma.configuratorProduct.findUnique({
    where: { shop_shopifyProductId: { shop, shopifyProductId } },
    select: {
      activeVersion: { select: { graph: true } },
    },
  });
  if (!product?.activeVersion) return null;
  const graph = productGraphSchema.parse(
    product.activeVersion.graph,
  ) as ProductGraph;
  if (graphCache.size > 200) graphCache.clear();
  graphCache.set(key, { expiresAt: Date.now() + 30_000, graph });
  return graph;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  return Response.json({ ok: true }, { headers: corsHeaders });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const raw = await request.text();
    if (!raw || raw.length > 24_000) throw new Error("Invalid pricing request");
    const payload = JSON.parse(raw) as Record<string, unknown>;
    const shop = String(payload.shop ?? "")
      .trim()
      .toLowerCase();
    const shopifyProductId = String(payload.productId ?? "").trim();
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) {
      throw new Error("Invalid shop");
    }
    if (!shopifyProductId.startsWith("gid://shopify/Product/")) {
      throw new Error("Invalid product");
    }
    const graph = await loadGraph(shop, shopifyProductId);
    if (!graph) {
      return Response.json(
        { ok: false, error: "Published configuration not found." },
        { status: 404, headers: corsHeaders },
      );
    }

    const incoming =
      payload.state &&
      typeof payload.state === "object" &&
      !Array.isArray(payload.state)
        ? (payload.state as Record<string, unknown>)
        : {};
    const defaults = createDefaultConfigurationState(graph);
    const state: ConfigurationState = {
      attributes: {
        ...defaults.attributes,
        ...scalarRecord(incoming.attributes),
      },
      components: {
        ...defaults.components,
        ...stringRecord(incoming.components),
      },
      materials: { ...defaults.materials, ...stringRecord(incoming.materials) },
      dimensions: {
        ...defaults.dimensions,
        ...numberRecord(incoming.dimensions),
      },
      visibility: {
        ...defaults.visibility,
        ...booleanRecord(incoming.visibility),
      },
      quantities: {
        ...defaults.quantities,
        ...numberRecord(incoming.quantities),
      },
    };

    const commerce = evaluateCommerceSnapshot(
      compileCommerceSnapshot(graph),
      state,
    );
    const effects = evaluateRules(graph.rules, state);
    return Response.json(
      {
        ok: true,
        pricing: {
          currency: commerce.currency,
          base: commerce.base,
          lineBase: commerce.lineBase,
          extra: commerce.extra,
          total: commerce.total,
        },
        effects: {
          visible: effects.visible,
          enabled: effects.enabled,
          required: effects.required,
        },
      },
      { headers: corsHeaders },
    );
  } catch {
    return Response.json({ ok: false }, { status: 400, headers: corsHeaders });
  }
};
