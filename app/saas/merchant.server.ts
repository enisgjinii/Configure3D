import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import {
  BILLING_PLAN_NAMES,
  PLANS,
  planKeyFromBillingName,
  planFromKey,
  type PlanKey,
} from "./plans";

export const BILLING_TEST_MODE = process.env.SHOPIFY_BILLING_TEST === "true";

const BILLING_CHECK_TIMEOUT_MS = 5_000;

async function withBillingTimeout<T>(promise: Promise<T>) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeout = setTimeout(
          () =>
            reject(new Error("Shopify Billing check timed out. Try again.")),
          BILLING_CHECK_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function devBillingShopSet() {
  return new Set(
    (process.env.CONFIGURE3D_DEV_BILLING_SHOPS ?? "")
      .split(",")
      .map((shop) => shop.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function hasDevelopmentBillingAccess(shop: string) {
  return devBillingShopSet().has(shop.trim().toLowerCase());
}

export async function ensureMerchantAccount(input: {
  shop: string;
  email?: string | null;
}) {
  const existing = await prisma.merchantAccount.findUnique({
    where: { shop: input.shop },
  });
  if (!existing) {
    return prisma.merchantAccount.create({
      data: {
        shop: input.shop,
        contactEmail: input.email ?? null,
        status: "ACTIVE",
        lastSeenAt: new Date(),
      },
    });
  }

  const staleLastSeen = Date.now() - existing.lastSeenAt.getTime() > 5 * 60_000;
  const needsUpdate =
    existing.status !== "ACTIVE" ||
    existing.uninstalledAt !== null ||
    staleLastSeen ||
    Boolean(input.email && input.email !== existing.contactEmail);
  if (!needsUpdate) return existing;

  return prisma.merchantAccount.update({
    where: { shop: input.shop },
    data: {
      status: "ACTIVE",
      uninstalledAt: null,
      ...(staleLastSeen ? { lastSeenAt: new Date() } : {}),
      ...(input.email ? { contactEmail: input.email } : {}),
    },
  });
}

export async function getBillingState(input: {
  billing: {
    check: (options?: any) => Promise<any>;
  };
  shop: string;
  email?: string | null;
}) {
  const account = await ensureMerchantAccount({
    shop: input.shop,
    email: input.email,
  });
  const developmentAccessAvailable = hasDevelopmentBillingAccess(input.shop);
  const storedPlanKey = account.planKey as PlanKey | null;

  // Approved development stores never need a Shopify Billing API round-trip.
  // Their selected plan is intentionally stored locally and creates no charge.
  if (developmentAccessAvailable) {
    return {
      account,
      active: Boolean(storedPlanKey),
      subscription: null,
      planKey: storedPlanKey,
      plan: planFromKey(storedPlanKey),
      billingError: null,
      isTest: BILLING_TEST_MODE,
      developmentAccess: Boolean(storedPlanKey),
      developmentAccessAvailable: true,
    };
  }

  let result: any = { hasActivePayment: false, appSubscriptions: [] };
  let billingError: string | null = null;
  try {
    result = await withBillingTimeout(
      input.billing.check({
        plans: BILLING_PLAN_NAMES,
        isTest: BILLING_TEST_MODE,
      }),
    );
  } catch (caught) {
    billingError =
      caught instanceof Error ? caught.message : "Billing check failed";
  }
  const activeSubscription = result.appSubscriptions?.[0] ?? null;
  const detectedPlanKey = planKeyFromBillingName(activeSubscription?.name);
  const planKey = detectedPlanKey ?? storedPlanKey;
  if (detectedPlanKey && detectedPlanKey !== account.planKey) {
    await prisma.merchantAccount.update({
      where: { shop: input.shop },
      data: { planKey: detectedPlanKey },
    });
  }
  return {
    account,
    active: Boolean(result.hasActivePayment && activeSubscription),
    subscription: activeSubscription,
    planKey,
    plan: planFromKey(planKey),
    billingError,
    isTest: BILLING_TEST_MODE,
    developmentAccess: false,
    developmentAccessAvailable: false,
  };
}

export async function assertPaidAccess(input: {
  billing: { check: (options?: any) => Promise<any> };
  shop: string;
  email?: string | null;
}) {
  const state = await getBillingState(input);
  if (!state.active || !state.plan) {
    throw new Response("A Configure3D plan is required before publishing.", {
      status: 402,
    });
  }
  return state;
}

export async function checkConfiguratorProductLimit(input: {
  shop: string;
  planKey: PlanKey;
  shopifyProductId: string;
}) {
  const existing = await prisma.configuratorProduct.findUnique({
    where: {
      shop_shopifyProductId: {
        shop: input.shop,
        shopifyProductId: input.shopifyProductId,
      },
    },
    select: { id: true },
  });
  const limit = PLANS[input.planKey].productLimit;
  if (existing)
    return { allowed: true as const, count: null, limit, message: null };
  const count = await prisma.configuratorProduct.count({
    where: { shop: input.shop },
  });
  if (count >= limit) {
    return {
      allowed: false as const,
      count,
      limit,
      message: `${PLANS[input.planKey].name} supports ${limit} configurator products. Upgrade your plan to publish another product.`,
    };
  }
  return { allowed: true as const, count, limit, message: null };
}

export async function recordBackup(input: {
  shop: string;
  configuratorProductId?: string | null;
  reason: string;
  snapshot: unknown;
}) {
  return prisma.merchantBackup.create({
    data: {
      shop: input.shop,
      configuratorProductId: input.configuratorProductId ?? null,
      reason: input.reason,
      snapshot: input.snapshot as Prisma.InputJsonValue,
    },
  });
}

export async function refreshOnboardingState(shop: string) {
  const [account, products, models, liveProducts] = await Promise.all([
    ensureMerchantAccount({ shop }),
    prisma.configuratorProduct.count({ where: { shop } }),
    prisma.modelAsset.count({ where: { configuratorProduct: { shop } } }),
    prisma.configuratorProduct.count({
      where: { shop, activeVersionId: { not: null } },
    }),
  ]);
  const step = !account.planKey
    ? 1
    : products === 0
      ? 2
      : models === 0
        ? 3
        : !account.themeConfirmedAt
          ? 4
          : liveProducts === 0
            ? 5
            : 6;
  return prisma.merchantAccount.update({
    where: { shop },
    data: {
      onboardingStep: step,
      ...(step >= 6 && !account.onboardingCompletedAt
        ? { onboardingCompletedAt: new Date() }
        : {}),
    },
  });
}
