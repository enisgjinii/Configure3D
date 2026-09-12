import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  compileCommerceSnapshot,
  evaluateCommerceSnapshot,
} from "@configure3d/core/commerce";
import type { ConfigurationState, ProductGraph } from "@configure3d/core/types";
import prisma from "../db.server";
import { productGraphSchema } from "../domain/product-graph";
import {
  PLANS,
  planKeyFromBillingName,
  savedConfigurationCapacity,
  type PlanKey,
} from "../saas/plans";
import { hasDevelopmentBillingAccess } from "../saas/merchant.server";
import { authenticate } from "../shopify.server";

const MAX_BODY_BYTES = 64_000;
const PUBLIC_ID_RE = /^[A-Za-z0-9_-]{20,64}$/;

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

function cleanScalar(
  value: unknown,
): string | number | boolean | null | undefined {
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
  ).slice(0, 80)) {
    if (!safeKey(key)) continue;
    const cleaned = cleanScalar(raw);
    if (cleaned !== undefined) output[key] = cleaned;
  }
  return output;
}

function stringRecord(value: unknown, maxLength = 500) {
  const output: Record<string, string | null> = {};
  if (!value || typeof value !== "object" || Array.isArray(value))
    return output;
  for (const [key, raw] of Object.entries(
    value as Record<string, unknown>,
  ).slice(0, 100)) {
    if (!safeKey(key)) continue;
    if (raw === null) output[key] = null;
    else if (typeof raw === "string") output[key] = raw.slice(0, maxLength);
  }
  return output;
}

function numberRecord(value: unknown) {
  const output: Record<string, number> = {};
  if (!value || typeof value !== "object" || Array.isArray(value))
    return output;
  for (const [key, raw] of Object.entries(
    value as Record<string, unknown>,
  ).slice(0, 100)) {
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
  ).slice(0, 120)) {
    if (safeKey(key) && typeof raw === "boolean") output[key] = raw;
  }
  return output;
}

function sanitizeRuntimeState(value: unknown) {
  const input =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  return {
    attributes: scalarRecord(input.attributes),
    components: stringRecord(input.components, 240),
    materials: stringRecord(input.materials, 240),
    dimensions: numberRecord(input.dimensions),
    visibility: booleanRecord(input.visibility),
    quantities: numberRecord(input.quantities),
    personalization: stringRecord(input.personalization, 2_500),
  };
}

function pricingState(
  state: ReturnType<typeof sanitizeRuntimeState>,
): ConfigurationState {
  return {
    attributes: state.attributes,
    components: state.components,
    materials: state.materials,
    dimensions: state.dimensions,
    visibility: state.visibility,
    quantities: state.quantities,
  };
}

function sanitizeSelection(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output: Record<
    string,
    {
      visible: boolean;
      color: string | null;
      price: number;
      finish: string;
      requires: string | null;
    }
  > = {};
  for (const [key, raw] of Object.entries(
    value as Record<string, unknown>,
  ).slice(0, 120)) {
    if (!safeKey(key) || !raw || typeof raw !== "object" || Array.isArray(raw))
      continue;
    const item = raw as Record<string, unknown>;
    output[key] = {
      visible: item.visible !== false,
      color: typeof item.color === "string" ? item.color.slice(0, 32) : null,
      price: Number.isFinite(Number(item.price)) ? Number(item.price) : 0,
      finish:
        typeof item.finish === "string" ? item.finish.slice(0, 48) : "original",
      requires:
        typeof item.requires === "string" ? item.requires.slice(0, 160) : null,
    };
  }
  return output;
}

async function productContext(shop: string, productId: string) {
  if (!productId.startsWith("gid://shopify/Product/"))
    throw new Error("Invalid product.");
  const product = await prisma.configuratorProduct.findUnique({
    where: { shop_shopifyProductId: { shop, shopifyProductId: productId } },
    select: {
      id: true,
      activeVersionId: true,
      activeVersion: { select: { id: true, graph: true } },
    },
  });
  if (!product?.activeVersion || !product.activeVersionId) {
    throw new Error("Published configuration not found.");
  }
  return {
    product,
    graph: productGraphSchema.parse(
      product.activeVersion.graph,
    ) as ProductGraph,
  };
}

async function requireActiveStoragePlan(
  admin: NonNullable<
    Awaited<ReturnType<typeof authenticate.public.appProxy>>["admin"]
  >,
  shop: string,
  planKey: PlanKey,
) {
  if (hasDevelopmentBillingAccess(shop)) return;
  const response = await admin.graphql(
    `#graphql
      query Configure3DAppProxyBilling {
        currentAppInstallation {
          activeSubscriptions { name status }
        }
      }
    `,
  );
  const payload = await response.json();
  const subscriptions =
    payload.data?.currentAppInstallation?.activeSubscriptions ?? [];
  const active = subscriptions.some(
    (subscription: { name?: string; status?: string }) =>
      subscription.status === "ACTIVE" &&
      planKeyFromBillingName(subscription.name) === planKey,
  );
  if (!active) {
    throw new Error(
      "An active Configure3D Shopify subscription is required for persistent saved configurations.",
    );
  }
}

async function saveConfiguration(
  admin: NonNullable<
    Awaited<ReturnType<typeof authenticate.public.appProxy>>["admin"]
  >,
  shop: string,
  body: Record<string, unknown>,
) {
  const productId = String(body.productId ?? "").trim();
  const { product, graph } = await productContext(shop, productId);
  const account = await prisma.merchantAccount.findUnique({
    where: { shop },
    select: { status: true, planKey: true },
  });
  const planKey = account?.planKey as PlanKey | null;
  const plan = planKey ? PLANS[planKey] : null;
  if (!account || account.status !== "ACTIVE" || !planKey || !plan) {
    throw new Error(
      "This store needs an active Configure3D plan before configurations can be saved.",
    );
  }
  await requireActiveStoragePlan(admin, shop, planKey);

  const activeVersion = product.activeVersion;
  if (!activeVersion) throw new Error("Published configuration not found.");
  const state = sanitizeRuntimeState(body.state);
  const selection = sanitizeSelection(body.selection);
  const commerce = evaluateCommerceSnapshot(
    compileCommerceSnapshot(graph),
    pricingState(state),
  );

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const publicId = randomBytes(16).toString("base64url");
    try {
      const stored = await prisma.$transaction(
        async (tx) => {
          const count = await tx.savedConfiguration.count({ where: { shop } });
          const capacity = savedConfigurationCapacity(planKey, count);
          if (!capacity.allowed) {
            throw new Error(
              `${plan.name} stores can keep up to ${capacity.limit.toLocaleString()} saved configurations. Delete older saved configurations or upgrade the plan.`,
            );
          }
          await tx.savedConfiguration.create({
            data: {
              publicId,
              shop,
              configuratorProductId: product.id,
              versionId: activeVersion.id,
              state: { version: 1, state, selection },
              pricing: {
                currency: commerce.currency,
                base: commerce.base,
                lineBase: commerce.lineBase,
                extra: commerce.extra,
                total: commerce.total,
              },
            },
          });
          return { usage: count + 1, limit: capacity.limit };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return {
        publicId,
        pricing: { currency: commerce.currency, total: commerce.total },
        ...stored,
      };
    } catch (error) {
      const retryable =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034";
      if (retryable && attempt === 0) continue;
      throw error;
    }
  }
  throw new Error("Could not save this configuration. Try again.");
}

async function loadConfiguration(shop: string, body: Record<string, unknown>) {
  const productId = String(body.productId ?? "").trim();
  const publicId = String(body.publicId ?? "").trim();
  if (!PUBLIC_ID_RE.test(publicId))
    throw new Error("Invalid saved configuration link.");
  const product = await prisma.configuratorProduct.findUnique({
    where: { shop_shopifyProductId: { shop, shopifyProductId: productId } },
    select: { id: true },
  });
  if (!product) throw new Error("Product not found.");
  const saved = await prisma.savedConfiguration.findFirst({
    where: {
      publicId,
      shop,
      configuratorProductId: product.id,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    },
    select: { state: true, pricing: true, createdAt: true },
  });
  if (!saved) throw new Error("Saved configuration not found or expired.");
  return {
    configuration: saved.state,
    pricing: saved.pricing,
    createdAt: saved.createdAt.toISOString(),
  };
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.public.appProxy(request);
  return Response.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
};

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const context = await authenticate.public.appProxy(request);
    if (!context.admin || !context.session) {
      return Response.json(
        { ok: false, error: "App is not installed." },
        { status: 401 },
      );
    }
    const raw = await request.text();
    if (!raw || raw.length > MAX_BODY_BYTES)
      throw new Error("Invalid configuration request.");
    const body = JSON.parse(raw) as Record<string, unknown>;
    const intent = String(body.intent ?? "");
    const result =
      intent === "save"
        ? await saveConfiguration(context.admin, context.session.shop, body)
        : intent === "load"
          ? await loadConfiguration(context.session.shop, body)
          : (() => {
              throw new Error("Unsupported configuration action.");
            })();
    return Response.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Configuration request failed.";
    return Response.json(
      { ok: false, error: message },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
};
