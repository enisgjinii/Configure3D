export const PLAN_STARTER = "Configure3D Starter";
export const PLAN_GROWTH = "Configure3D Growth";
export const PLAN_SCALE = "Configure3D Scale";

export const PLAN_KEYS = ["starter", "growth", "scale"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

export type PlanDefinition = {
  key: PlanKey;
  billingName: string;
  name: string;
  monthlyUsd: number;
  productLimit: number;
  savedConfigurationLimit: number;
  analyticsDays: number;
  features: string[];
};

export const PLANS: Record<PlanKey, PlanDefinition> = {
  starter: {
    key: "starter",
    billingName: PLAN_STARTER,
    name: "Starter",
    monthlyUsd: 49,
    productLimit: 3,
    savedConfigurationLimit: 500,
    analyticsDays: 30,
    features: [
      "Up to 3 configurator products",
      "3D + 2D product configuration",
      "Dynamic pricing + Shopify cart",
      "Model health + QA",
      "30-day analytics",
      "Email support",
    ],
  },
  growth: {
    key: "growth",
    billingName: PLAN_GROWTH,
    name: "Growth",
    monthlyUsd: 99,
    productLimit: 15,
    savedConfigurationLimit: 5000,
    analyticsDays: 180,
    features: [
      "Up to 15 configurator products",
      "Everything in Starter",
      "Quotes + production BOM",
      "Reusable material library",
      "180-day analytics",
      "Priority support",
    ],
  },
  scale: {
    key: "scale",
    billingName: PLAN_SCALE,
    name: "Scale",
    monthlyUsd: 299,
    productLimit: 100,
    savedConfigurationLimit: 50000,
    analyticsDays: 730,
    features: [
      "Up to 100 configurator products",
      "Everything in Growth",
      "Advanced rules + production workflows",
      "2-year analytics retention",
      "High-volume configuration storage",
      "Priority onboarding support",
    ],
  },
};

export const BILLING_PLAN_NAMES = Object.values(PLANS).map(
  (plan) => plan.billingName,
);

export function planKeyFromBillingName(name?: string | null): PlanKey | null {
  if (!name) return null;
  return PLAN_KEYS.find((key) => PLANS[key].billingName === name) ?? null;
}

export function planFromKey(key?: string | null) {
  return key && PLAN_KEYS.includes(key as PlanKey)
    ? PLANS[key as PlanKey]
    : null;
}

export function billingNameFromPlanKey(key: PlanKey) {
  switch (key) {
    case "starter":
      return PLAN_STARTER;
    case "growth":
      return PLAN_GROWTH;
    case "scale":
      return PLAN_SCALE;
  }
}

export function savedConfigurationCapacity(
  planKey: PlanKey,
  currentCount: number,
) {
  const plan = PLANS[planKey];
  const count = Math.max(0, Math.floor(Number(currentCount) || 0));
  return {
    allowed: count < plan.savedConfigurationLimit,
    count,
    limit: plan.savedConfigurationLimit,
    remaining: Math.max(0, plan.savedConfigurationLimit - count),
  };
}
