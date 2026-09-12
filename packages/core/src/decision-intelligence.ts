import type {
  AttributeChoice,
  AttributeDefinition,
  ConfigurationState,
  OptionValue,
  PriceExpression,
  PricingRule,
  ProductGraph,
  ProductRule,
  RuleAction,
  RuleCondition,
  RuleEffects,
  RuleGroup,
} from "./types";
import { evaluatePricing, evaluateExpression } from "./pricing";
import {
  buildRuleContext,
  evaluateCondition,
  evaluateGroup,
  evaluateRules,
  getPath,
} from "./rules";

export type DecisionConditionTrace = {
  kind: "condition";
  field: string;
  operator: RuleCondition["operator"];
  expected: unknown;
  actual: unknown;
  passed: boolean;
};

export type DecisionGroupTrace = {
  kind: "group";
  operator: RuleGroup["operator"];
  passed: boolean;
  conditions: Array<DecisionConditionTrace | DecisionGroupTrace>;
};

export type DecisionRuleTrace = {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  matched: boolean;
  when: DecisionGroupTrace;
  actions: RuleAction[];
};

export type DecisionExpressionTrace = {
  type: PriceExpression["type"];
  value: number;
  path?: string;
  fallback?: number;
  operator?: string;
  children?: DecisionExpressionTrace[];
};

export type DecisionPricingRuleTrace = {
  id: string;
  name: string;
  enabled: boolean;
  matched: boolean;
  mode: PricingRule["mode"];
  condition?: DecisionGroupTrace;
  expression: DecisionExpressionTrace;
  amount: number;
  delta: number;
  runningTotal: number;
};

export type DecisionPricingTrace = {
  currency: string;
  base: DecisionExpressionTrace;
  pricingRules: DecisionPricingRuleTrace[];
  ruleActionAdjustments: Array<{
    ruleId: string;
    ruleName: string;
    amount: number;
    runningTotal: number;
  }>;
  total: number;
};

export type DecisionEffectChange = {
  kind: "visible" | "enabled" | "value" | "material" | "component" | "required";
  target: string;
  before: unknown;
  after: unknown;
};

export type DecisionProductionItem = {
  id: string;
  label: string;
  sku: string | null;
  quantity: number;
};

export type DecisionChoiceImpact = {
  attributeId: string;
  attributeLabel: string;
  choiceId: string;
  choiceLabel: string;
  selectedValue: OptionValue;
  priceBefore: number;
  priceAfter: number;
  priceDelta: number;
  rulesTriggered: Array<{ id: string; name: string }>;
  rulesReleased: Array<{ id: string; name: string }>;
  requirementsAdded: string[];
  requirementsRemoved: string[];
  effects: DecisionEffectChange[];
  productionAdded: DecisionProductionItem[];
  productionRemoved: DecisionProductionItem[];
  variantMatchesBefore: string[];
  variantMatchesAfter: string[];
  explanation: DecisionRuleTrace[];
};

export type DecisionAttributeAnalysis = {
  attributeId: string;
  attributeLabel: string;
  path: string;
  choices: DecisionChoiceImpact[];
};

export type DecisionLensReport = {
  baselineState: ConfigurationState;
  baselinePrice: number;
  currency: string;
  ruleTrace: DecisionRuleTrace[];
  pricingTrace: DecisionPricingTrace;
  attributes: DecisionAttributeAnalysis[];
  totals: {
    choicesAnalyzed: number;
    choicesWithPriceImpact: number;
    choicesWithRuleImpact: number;
    choicesWithProductionImpact: number;
  };
};

function traceCondition(
  condition: RuleCondition,
  context: unknown,
): DecisionConditionTrace {
  const actual = getPath(context, condition.field);
  return {
    kind: "condition",
    field: condition.field,
    operator: condition.operator,
    expected: condition.value,
    actual,
    passed: evaluateCondition(condition, actual),
  };
}

export function explainRuleGroup(
  group: RuleGroup,
  context: unknown,
): DecisionGroupTrace {
  const conditions = group.conditions.map((entry) =>
    entry.kind === "group"
      ? explainRuleGroup(entry, context)
      : traceCondition(entry, context),
  );
  return {
    kind: "group",
    operator: group.operator,
    passed:
      group.operator === "AND"
        ? conditions.every((condition) => condition.passed)
        : conditions.some((condition) => condition.passed),
    conditions,
  };
}

export function explainRules(
  rules: ProductRule[],
  state: ConfigurationState,
): DecisionRuleTrace[] {
  const context = buildRuleContext(state);
  return [...rules]
    .sort((a, b) => a.priority - b.priority)
    .map((rule) => {
      const when = explainRuleGroup(rule.when, context);
      return {
        id: rule.id,
        name: rule.name,
        enabled: rule.enabled,
        priority: rule.priority,
        matched: rule.enabled && when.passed,
        when,
        actions: rule.actions,
      };
    });
}

export function explainPriceExpression(
  expression: PriceExpression,
  context: unknown,
): DecisionExpressionTrace {
  if (expression.type === "literal") {
    return { type: expression.type, value: expression.value };
  }
  if (expression.type === "ref") {
    return {
      type: expression.type,
      value: evaluateExpression(expression, context),
      path: expression.path,
      fallback: expression.fallback,
    };
  }
  if (expression.type === "sum") {
    const children = expression.items.map((item) =>
      explainPriceExpression(item, context),
    );
    return {
      type: expression.type,
      value: evaluateExpression(expression, context),
      children,
    };
  }
  return {
    type: expression.type,
    operator: expression.operator,
    value: evaluateExpression(expression, context),
    children: [
      explainPriceExpression(expression.left, context),
      explainPriceExpression(expression.right, context),
    ],
  };
}

export function explainPricing(
  graph: Pick<ProductGraph, "pricing" | "rules">,
  state: ConfigurationState,
): DecisionPricingTrace {
  const context = buildRuleContext(state);
  const authoritative = evaluatePricing(graph.pricing, graph.rules, state);
  const base = explainPriceExpression(graph.pricing.base, context);
  let runningTotal = base.value;
  const pricingRules = graph.pricing.rules.map((rule) => {
    const condition = rule.when
      ? explainRuleGroup(rule.when, context)
      : undefined;
    const matched = rule.enabled && (!condition || condition.passed);
    const expression = explainPriceExpression(rule.amount, context);
    let delta = 0;
    if (matched) {
      if (rule.mode === "replace") {
        delta = expression.value - runningTotal;
        runningTotal = expression.value;
      } else if (rule.mode === "percentage") {
        delta = runningTotal * (expression.value / 100);
        runningTotal += delta;
      } else {
        delta = expression.value;
        runningTotal += delta;
      }
    }
    return {
      id: rule.id,
      name: rule.name,
      enabled: rule.enabled,
      matched,
      mode: rule.mode,
      condition,
      expression,
      amount: expression.value,
      delta,
      runningTotal,
    };
  });

  const ruleActionAdjustments: DecisionPricingTrace["ruleActionAdjustments"] =
    [];
  explainRules(graph.rules, state)
    .filter((rule) => rule.matched)
    .forEach((rule) => {
      rule.actions.forEach((action) => {
        if (action.type !== "price_adjustment") return;
        runningTotal += action.amount;
        ruleActionAdjustments.push({
          ruleId: rule.id,
          ruleName: rule.name,
          amount: action.amount,
          runningTotal,
        });
      });
    });

  return {
    currency: graph.pricing.currency,
    base,
    pricingRules,
    ruleActionAdjustments,
    total: authoritative.total,
  };
}

function cloneState(state: ConfigurationState): ConfigurationState {
  return structuredClone(state);
}

function setStatePath(
  state: ConfigurationState,
  path: string,
  value: OptionValue,
): ConfigurationState {
  const next = cloneState(state);
  const parts = path.split(".").filter(Boolean);
  if (!parts.length) return next;
  let cursor = next as unknown as Record<string, unknown>;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const key = parts[index];
    const existing = cursor[key];
    if (!existing || typeof existing !== "object" || Array.isArray(existing)) {
      cursor[key] = {};
    }
    cursor = cursor[key] as Record<string, unknown>;
  }
  cursor[parts[parts.length - 1]] = value;
  return next;
}

export function createDefaultConfigurationState(
  graph: ProductGraph,
): ConfigurationState {
  let state: ConfigurationState = {
    attributes: {},
    components: {},
    materials: {},
    dimensions: {},
    visibility: {},
    quantities: {},
  };

  graph.attributes.forEach((attribute) => {
    if (attribute.defaultValue !== undefined) {
      state = setStatePath(state, attribute.path, attribute.defaultValue);
    }
  });

  const walkComponents = (nodes: ProductGraph["components"]) => {
    nodes.forEach((component) => {
      if (component.defaultChildId) {
        state.components[component.id] = component.defaultChildId;
      }
      walkComponents(component.children);
    });
  };
  walkComponents(graph.components);

  graph.materialSlots.forEach((slot) => {
    if (slot.defaultMaterialId) {
      state.materials[slot.id] = slot.defaultMaterialId;
    }
  });

  return state;
}

function mapChanges(
  kind: DecisionEffectChange["kind"],
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys]
    .filter((key) => !Object.is(before[key], after[key]))
    .map<DecisionEffectChange>((key) => ({
      kind,
      target: key,
      before: before[key],
      after: after[key],
    }));
}

function compareRuleEffects(before: RuleEffects, after: RuleEffects) {
  const changes: DecisionEffectChange[] = [
    ...mapChanges("visible", before.visible, after.visible),
    ...mapChanges("enabled", before.enabled, after.enabled),
    ...mapChanges("value", before.values, after.values),
    ...mapChanges("material", before.materials, after.materials),
    ...mapChanges("component", before.components, after.components),
  ];
  const beforeRequired = new Set(before.required);
  const afterRequired = new Set(after.required);
  const requirementsAdded = after.required.filter(
    (target) => !beforeRequired.has(target),
  );
  const requirementsRemoved = before.required.filter(
    (target) => !afterRequired.has(target),
  );
  requirementsAdded.forEach((target) =>
    changes.push({
      kind: "required",
      target,
      before: false,
      after: true,
    }),
  );
  requirementsRemoved.forEach((target) =>
    changes.push({
      kind: "required",
      target,
      before: true,
      after: false,
    }),
  );
  return { changes, requirementsAdded, requirementsRemoved };
}

function evaluateProduction(
  graph: ProductGraph,
  state: ConfigurationState,
): DecisionProductionItem[] {
  const context = buildRuleContext(state);
  return graph.production.bomRules
    .filter((rule) => !rule.when || evaluateGroup(rule.when, context))
    .map((rule) => ({
      id: rule.id,
      label: rule.label,
      sku: rule.sku ?? null,
      quantity: evaluateExpression(rule.quantity, context),
    }));
}

function evaluateVariants(graph: ProductGraph, state: ConfigurationState) {
  const context = buildRuleContext(state);
  return graph.commerce.variantMappings
    .filter((mapping) => evaluateGroup(mapping.when, context))
    .map((mapping) => mapping.shopifyVariantId);
}

function diffProduction(
  before: DecisionProductionItem[],
  after: DecisionProductionItem[],
) {
  const beforeById = new Map(before.map((item) => [item.id, item]));
  const afterById = new Map(after.map((item) => [item.id, item]));
  const added = after.filter((item) => {
    const previous = beforeById.get(item.id);
    return !previous || previous.quantity !== item.quantity;
  });
  const removed = before.filter((item) => {
    const next = afterById.get(item.id);
    return !next || next.quantity !== item.quantity;
  });
  return { added, removed };
}

export function simulateAttributeChoice(
  graph: ProductGraph,
  state: ConfigurationState,
  attribute: AttributeDefinition,
  choice: AttributeChoice,
): DecisionChoiceImpact {
  const beforePricing = evaluatePricing(graph.pricing, graph.rules, state);
  const beforeRules = explainRules(graph.rules, state);
  const beforeEffects = evaluateRules(graph.rules, state);
  const beforeProduction = evaluateProduction(graph, state);
  const beforeVariants = evaluateVariants(graph, state);

  const nextState = setStatePath(state, attribute.path, choice.value);
  const afterPricing = evaluatePricing(graph.pricing, graph.rules, nextState);
  const afterRules = explainRules(graph.rules, nextState);
  const afterEffects = evaluateRules(graph.rules, nextState);
  const afterProduction = evaluateProduction(graph, nextState);
  const afterVariants = evaluateVariants(graph, nextState);

  const beforeMatched = new Set(
    beforeRules.filter((rule) => rule.matched).map((rule) => rule.id),
  );
  const afterMatched = new Set(
    afterRules.filter((rule) => rule.matched).map((rule) => rule.id),
  );
  const rulesTriggered = afterRules
    .filter((rule) => rule.matched && !beforeMatched.has(rule.id))
    .map((rule) => ({ id: rule.id, name: rule.name }));
  const rulesReleased = beforeRules
    .filter((rule) => rule.matched && !afterMatched.has(rule.id))
    .map((rule) => ({ id: rule.id, name: rule.name }));
  const effectDiff = compareRuleEffects(beforeEffects, afterEffects);
  const productionDiff = diffProduction(beforeProduction, afterProduction);

  return {
    attributeId: attribute.id,
    attributeLabel: attribute.label,
    choiceId: choice.id,
    choiceLabel: choice.label,
    selectedValue: choice.value,
    priceBefore: beforePricing.total,
    priceAfter: afterPricing.total,
    priceDelta:
      Math.round((afterPricing.total - beforePricing.total) * 100) / 100,
    rulesTriggered,
    rulesReleased,
    requirementsAdded: effectDiff.requirementsAdded,
    requirementsRemoved: effectDiff.requirementsRemoved,
    effects: effectDiff.changes,
    productionAdded: productionDiff.added,
    productionRemoved: productionDiff.removed,
    variantMatchesBefore: beforeVariants,
    variantMatchesAfter: afterVariants,
    explanation: afterRules.filter(
      (rule) =>
        rule.matched ||
        rulesReleased.some((released) => released.id === rule.id),
    ),
  };
}

export function buildDecisionLens(
  graph: ProductGraph,
  state = createDefaultConfigurationState(graph),
): DecisionLensReport {
  const attributes = graph.attributes
    .filter((attribute) => attribute.choices?.length)
    .map((attribute) => ({
      attributeId: attribute.id,
      attributeLabel: attribute.label,
      path: attribute.path,
      choices: (attribute.choices ?? []).map((choice) =>
        simulateAttributeChoice(graph, state, attribute, choice),
      ),
    }));
  const choices = attributes.flatMap((attribute) => attribute.choices);
  return {
    baselineState: state,
    baselinePrice: evaluatePricing(graph.pricing, graph.rules, state).total,
    currency: graph.pricing.currency,
    ruleTrace: explainRules(graph.rules, state),
    pricingTrace: explainPricing(graph, state),
    attributes,
    totals: {
      choicesAnalyzed: choices.length,
      choicesWithPriceImpact: choices.filter(
        (choice) => choice.priceDelta !== 0,
      ).length,
      choicesWithRuleImpact: choices.filter(
        (choice) =>
          choice.rulesTriggered.length > 0 || choice.rulesReleased.length > 0,
      ).length,
      choicesWithProductionImpact: choices.filter(
        (choice) =>
          choice.productionAdded.length > 0 ||
          choice.productionRemoved.length > 0,
      ).length,
    },
  };
}
