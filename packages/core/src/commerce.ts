import type {
  ConfigurationState,
  PriceExpression,
  PricingRule,
  ProductGraph,
  ProductRule,
  RuleGroup,
} from "./types";
import { buildRuleContext, evaluateGroup } from "./rules";
import { evaluateExpression } from "./pricing";

export type CommerceSnapshot = {
  schemaVersion: 1;
  currency: string;
  base: PriceExpression;
  pricingRules: PricingRule[];
  rulePriceAdjustments: Array<{
    id: string;
    name: string;
    when: RuleGroup;
    amount: number;
  }>;
};

export function compileCommerceSnapshot(graph: ProductGraph): CommerceSnapshot {
  const rulePriceAdjustments = graph.rules.flatMap((rule: ProductRule) =>
    rule.enabled
      ? rule.actions
          .filter((action) => action.type === "price_adjustment")
          .map((action, index) => ({
            id: `${rule.id}:${index}`,
            name: rule.name,
            when: rule.when,
            amount: action.type === "price_adjustment" ? action.amount : 0,
          }))
      : [],
  );

  return {
    schemaVersion: 1,
    currency: graph.pricing.currency,
    base: graph.pricing.base,
    pricingRules: graph.pricing.rules.filter((rule) => rule.enabled),
    rulePriceAdjustments,
  };
}

export function evaluateCommerceSnapshot(
  snapshot: CommerceSnapshot,
  state: ConfigurationState,
) {
  const context = buildRuleContext(state);
  let total = evaluateExpression(snapshot.base, context);
  const base = total;
  const adjustments: Array<{ source: string; amount: number }> = [];

  snapshot.pricingRules
    .filter((rule) => rule.enabled)
    .forEach((rule) => {
      if (rule.when && !evaluateGroup(rule.when, context)) return;
      const amount = evaluateExpression(rule.amount, context);
      if (rule.mode === "replace") {
        adjustments.push({ source: rule.id, amount: amount - total });
        total = amount;
      } else if (rule.mode === "percentage") {
        const delta = (total * amount) / 100;
        adjustments.push({ source: rule.id, amount: delta });
        total += delta;
      } else {
        adjustments.push({ source: rule.id, amount });
        total += amount;
      }
    });

  snapshot.rulePriceAdjustments.forEach((rule) => {
    if (!evaluateGroup(rule.when, context)) return;
    adjustments.push({ source: rule.id, amount: rule.amount });
    total += rule.amount;
  });

  total = Math.max(0, Math.round(total * 100) / 100);
  const lineBase = Math.min(base, total);
  return {
    currency: snapshot.currency,
    base,
    lineBase,
    adjustments,
    extra: Math.max(0, total - lineBase),
    total,
  };
}
