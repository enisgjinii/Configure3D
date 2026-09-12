import type {
  ProductRule,
  RuleAction,
  RuleCondition,
  RuleGroup,
} from "./types";

export type RuleDiagnostic = {
  id: string;
  severity: "info" | "warning" | "error";
  title: string;
  detail: string;
  ruleIds: string[];
};

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, nested]) => `${key}:${stable(nested)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function conditionSignature(condition: RuleCondition) {
  return `${condition.field}|${condition.operator}|${stable(condition.value)}`;
}

function groupSignature(group: RuleGroup): string {
  return `${group.operator}(${group.conditions
    .map((entry) =>
      entry.kind === "group"
        ? groupSignature(entry)
        : conditionSignature(entry),
    )
    .sort()
    .join("&")})`;
}

function actionTarget(action: RuleAction) {
  if ("target" in action && action.target) return action.target;
  return action.type === "price_adjustment" ? "__price__" : action.type;
}

function actionValue(action: RuleAction) {
  if (action.type === "price_adjustment") return action.amount;
  if (action.type === "set_value") return action.value;
  if (action.type === "set_material") return action.materialId;
  if (action.type === "set_component") return action.componentId;
  return action.type;
}

function incompatible(left: RuleAction, right: RuleAction) {
  const pair = new Set([left.type, right.type]);
  if (pair.has("show") && pair.has("hide")) return true;
  if (pair.has("enable") && pair.has("disable")) return true;
  if (
    left.type === right.type &&
    ["set_value", "set_material", "set_component"].includes(left.type)
  ) {
    return stable(actionValue(left)) !== stable(actionValue(right));
  }
  return false;
}

export function analyzeRuleSet(rules: ProductRule[]) {
  const diagnostics: RuleDiagnostic[] = [];
  const enabled = rules.filter((rule) => rule.enabled);

  for (const rule of rules) {
    if (!rule.when.conditions.length) {
      diagnostics.push({
        id: `empty-condition:${rule.id}`,
        severity: "error",
        title: "Rule has no condition",
        detail: `${rule.name} can never make a meaningful decision until at least one IF condition is defined.`,
        ruleIds: [rule.id],
      });
    }
    if (!rule.actions.length) {
      diagnostics.push({
        id: `empty-action:${rule.id}`,
        severity: "warning",
        title: "Rule has no action",
        detail: `${rule.name} can match but currently changes nothing.`,
        ruleIds: [rule.id],
      });
    }
    if (!rule.enabled) {
      diagnostics.push({
        id: `disabled:${rule.id}`,
        severity: "info",
        title: "Rule disabled",
        detail: `${rule.name} is preserved but excluded from evaluation.`,
        ruleIds: [rule.id],
      });
    }
  }

  const signatures = new Map<string, ProductRule[]>();
  for (const rule of enabled) {
    const key = groupSignature(rule.when);
    signatures.set(key, [...(signatures.get(key) ?? []), rule]);
  }

  for (const sameWhen of signatures.values()) {
    if (sameWhen.length < 2) continue;
    for (let i = 0; i < sameWhen.length; i += 1) {
      for (let j = i + 1; j < sameWhen.length; j += 1) {
        const left = sameWhen[i];
        const right = sameWhen[j];
        const leftActions = left.actions
          .map(
            (action) =>
              `${actionTarget(action)}|${action.type}|${stable(actionValue(action))}`,
          )
          .sort();
        const rightActions = right.actions
          .map(
            (action) =>
              `${actionTarget(action)}|${action.type}|${stable(actionValue(action))}`,
          )
          .sort();
        if (stable(leftActions) === stable(rightActions)) {
          diagnostics.push({
            id: `duplicate:${left.id}:${right.id}`,
            severity: "warning",
            title: "Duplicate rule behavior",
            detail: `${left.name} and ${right.name} have the same IF condition and equivalent actions.`,
            ruleIds: [left.id, right.id],
          });
        }

        for (const leftAction of left.actions) {
          for (const rightAction of right.actions) {
            if (actionTarget(leftAction) !== actionTarget(rightAction))
              continue;
            if (!incompatible(leftAction, rightAction)) continue;
            diagnostics.push({
              id: `conflict:${left.id}:${right.id}:${actionTarget(leftAction)}`,
              severity: "error",
              title: "Conflicting actions",
              detail: `${left.name} and ${right.name} can match the same state but apply incompatible actions to ${actionTarget(leftAction)}. Priority decides the final effect and should be reviewed.`,
              ruleIds: [left.id, right.id],
            });
          }
        }
      }
    }
  }

  const errors = diagnostics.filter((item) => item.severity === "error").length;
  const warnings = diagnostics.filter(
    (item) => item.severity === "warning",
  ).length;
  return {
    diagnostics,
    errors,
    warnings,
    healthy: errors === 0,
    enabledRules: enabled.length,
  };
}
