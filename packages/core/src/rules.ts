import type {
  ConfigurationState,
  ProductRule,
  RuleCondition,
  RuleEffects,
  RuleGroup,
} from "./types";

export function getPath(source: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((value, key) => {
    if (!value || typeof value !== "object") return undefined;
    return (value as Record<string, unknown>)[key];
  }, source);
}

export function evaluateCondition(condition: RuleCondition, actual: unknown) {
  const expected = condition.value;
  switch (condition.operator) {
    case "eq":
      return actual === expected;
    case "neq":
      return actual !== expected;
    case "gt":
      return Number(actual) > Number(expected);
    case "gte":
      return Number(actual) >= Number(expected);
    case "lt":
      return Number(actual) < Number(expected);
    case "lte":
      return Number(actual) <= Number(expected);
    case "in":
      return Array.isArray(expected) && expected.includes(actual);
    case "not_in":
      return Array.isArray(expected) && !expected.includes(actual);
    case "contains":
      return Array.isArray(actual)
        ? actual.includes(expected)
        : String(actual ?? "").includes(String(expected ?? ""));
    case "truthy":
      return Boolean(actual);
    case "falsy":
      return !actual;
  }
}

export function evaluateGroup(group: RuleGroup, context: unknown): boolean {
  const results = group.conditions.map((entry) =>
    entry.kind === "group"
      ? evaluateGroup(entry, context)
      : evaluateCondition(entry, getPath(context, entry.field)),
  );
  return group.operator === "AND"
    ? results.every(Boolean)
    : results.some(Boolean);
}

export function buildRuleContext(state: ConfigurationState) {
  return {
    attributes: state.attributes,
    components: state.components,
    materials: state.materials,
    dimensions: state.dimensions,
    visibility: state.visibility,
    quantities: state.quantities,
  };
}

export function evaluateRules(
  rules: ProductRule[],
  state: ConfigurationState,
): RuleEffects {
  const effects: RuleEffects = {
    visible: {},
    enabled: {},
    required: [],
    values: {},
    materials: {},
    components: {},
    priceAdjustments: [],
  };
  const context = buildRuleContext(state);
  [...rules]
    .filter((rule) => rule.enabled)
    .sort((a, b) => a.priority - b.priority)
    .forEach((rule) => {
      if (!evaluateGroup(rule.when, context)) return;
      rule.actions.forEach((action) => {
        if (action.type === "show") effects.visible[action.target] = true;
        else if (action.type === "hide") effects.visible[action.target] = false;
        else if (action.type === "enable")
          effects.enabled[action.target] = true;
        else if (action.type === "disable")
          effects.enabled[action.target] = false;
        else if (action.type === "require")
          effects.required.push(action.target);
        else if (action.type === "set_value")
          effects.values[action.target] = action.value;
        else if (action.type === "set_material")
          effects.materials[action.target] = action.materialId;
        else if (action.type === "set_component")
          effects.components[action.target] = action.componentId;
        else if (action.type === "price_adjustment")
          effects.priceAdjustments.push(action.amount);
      });
    });
  effects.required = [...new Set(effects.required)];
  return effects;
}
