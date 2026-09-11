import type {
  ConfigurationState,
  PriceExpression,
  PricingModel,
  PricingResult,
  ProductRule,
} from "./types";
import {
  buildRuleContext,
  evaluateGroup,
  evaluateRules,
  getPath,
} from "./rules";

export function evaluateExpression(
  expression: PriceExpression,
  context: unknown,
): number {
  if (expression.type === "literal") return expression.value;
  if (expression.type === "ref") {
    const value = Number(getPath(context, expression.path));
    return Number.isFinite(value) ? value : (expression.fallback ?? 0);
  }
  if (expression.type === "sum")
    return expression.items.reduce(
      (sum, item) => sum + evaluateExpression(item, context),
      0,
    );
  const left = evaluateExpression(expression.left, context);
  const right = evaluateExpression(expression.right, context);
  if (expression.operator === "add") return left + right;
  if (expression.operator === "subtract") return left - right;
  if (expression.operator === "multiply") return left * right;
  if (expression.operator === "divide") return right === 0 ? 0 : left / right;
  if (expression.operator === "min") return Math.min(left, right);
  return Math.max(left, right);
}

export function evaluatePricing(
  model: PricingModel,
  rules: ProductRule[],
  state: ConfigurationState,
): PricingResult {
  const context = buildRuleContext(state);
  let total = evaluateExpression(model.base, context);
  const base = total;
  const adjustments: PricingResult["adjustments"] = [];

  model.rules
    .filter((rule) => rule.enabled)
    .forEach((rule) => {
      if (rule.when && !evaluateGroup(rule.when, context)) return;
      const amount = evaluateExpression(rule.amount, context);
      if (rule.mode === "replace") {
        adjustments.push({ source: rule.id, amount: amount - total });
        total = amount;
      } else if (rule.mode === "percentage") {
        const delta = total * (amount / 100);
        adjustments.push({ source: rule.id, amount: delta });
        total += delta;
      } else {
        adjustments.push({ source: rule.id, amount });
        total += amount;
      }
    });

  evaluateRules(rules, state).priceAdjustments.forEach((amount, index) => {
    adjustments.push({ source: `rule-action-${index + 1}`, amount });
    total += amount;
  });

  return {
    currency: model.currency,
    base,
    adjustments,
    total: Math.max(0, Math.round(total * 100) / 100),
  };
}
