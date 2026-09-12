import { describe, expect, test } from "vitest";
import {
  buildDecisionLens,
  compileCommerceSnapshot,
  evaluateCommerceSnapshot,
  evaluatePricing,
  evaluateRules,
  runQa,
  withDeterministicModelInsights,
  type ConfigurationState,
  type ProductGraph,
} from "./index";

const state: ConfigurationState = {
  attributes: {},
  components: { roof: "louvered" },
  materials: {},
  dimensions: { width: 4, height: 5 },
  visibility: { led: true },
  quantities: {},
};

const graph: ProductGraph = {
  schemaVersion: 1,
  product: {
    id: "p1",
    name: "Pergola",
    shopifyProductId: "gid://shopify/Product/1",
    currency: "EUR",
    unitSystem: "metric",
  },
  model: {
    sourceUrl: "https://cdn.test/pergola.glb",
    report: { meshes: 8, materials: 4, triangles: 120000, animations: 0 },
  },
  components: [],
  materialSlots: [],
  attributes: [
    {
      id: "width-choice",
      label: "Width",
      type: "buttons",
      path: "dimensions.width",
      defaultValue: 4,
      choices: [
        { id: "w3", label: "3 m", value: 3 },
        { id: "w4", label: "4 m", value: 4 },
      ],
    },
  ],
  rules: [
    {
      id: "support-rule",
      name: "Large roof support",
      enabled: true,
      priority: 10,
      when: {
        kind: "group",
        operator: "AND",
        conditions: [
          {
            kind: "condition",
            field: "dimensions.width",
            operator: "gte",
            value: 4,
          },
        ],
      },
      actions: [
        { type: "require", target: "center-support" },
        { type: "price_adjustment", amount: 275 },
      ],
    },
  ],
  pricing: {
    currency: "EUR",
    base: { type: "literal", value: 1000 },
    rules: [
      {
        id: "area",
        name: "Area price",
        enabled: true,
        amount: {
          type: "binary",
          operator: "multiply",
          left: {
            type: "binary",
            operator: "multiply",
            left: { type: "ref", path: "dimensions.width" },
            right: { type: "ref", path: "dimensions.height" },
          },
          right: { type: "literal", value: 50 },
        },
        mode: "add",
      },
    ],
  },
  commerce: {
    variantMappings: [
      {
        id: "variant-wide",
        shopifyVariantId: "gid://shopify/ProductVariant/4",
        when: {
          kind: "group",
          operator: "AND",
          conditions: [
            {
              kind: "condition",
              field: "dimensions.width",
              operator: "gte",
              value: 4,
            },
          ],
        },
      },
    ],
    marketAware: true,
    b2bAware: false,
  },
  production: {
    bomRules: [
      {
        id: "wide-support",
        sku: "SUPPORT-4M",
        label: "Center support",
        quantity: { type: "literal", value: 1 },
        when: {
          kind: "group",
          operator: "AND",
          conditions: [
            {
              kind: "condition",
              field: "dimensions.width",
              operator: "gte",
              value: 4,
            },
          ],
        },
      },
    ],
    metadata: {},
  },
  experience: {
    defaultCamera: "iso",
    explode: true,
    dimensions: true,
    hotspots: true,
  },
};

describe("Configure3D core", () => {
  test("evaluates rule effects deterministically", () => {
    const effects = evaluateRules(graph.rules, state);
    expect(effects.required).toContain("center-support");
    expect(effects.priceAdjustments).toEqual([275]);
  });

  test("evaluates dimension pricing without eval", () => {
    const result = evaluatePricing(graph.pricing, graph.rules, state);
    expect(result.base).toBe(1000);
    expect(result.total).toBe(2275);
  });

  test("commerce snapshot matches core pricing", () => {
    const snapshot = compileCommerceSnapshot(graph);
    const result = evaluateCommerceSnapshot(snapshot, state);
    expect(result.base).toBe(1000);
    expect(result.extra).toBe(1275);
    expect(result.total).toBe(2275);
  });

  test("QA produces actionable model warnings", () => {
    const heavy: ProductGraph = structuredClone(graph);
    heavy.model.report = {
      meshes: 20,
      materials: 8,
      triangles: 2400000,
      animations: 0,
      maxTextureSize: 8192,
    };
    const qa = runQa(heavy);
    expect(qa.issues.some((issue) => issue.id === "model:triangles")).toBe(
      true,
    );
    expect(qa.issues.some((issue) => issue.id === "model:texture-size")).toBe(
      true,
    );
    expect(qa.score).toBeLessThan(100);
  });

  test("model analysis creates deterministic review suggestions", () => {
    const report = withDeterministicModelInsights({
      fileSizeBytes: 18 * 1024 * 1024,
      meshes: 2,
      materials: 2,
      triangles: 650000,
      vertices: 410000,
      textures: 1,
      animations: 0,
      maxTextureSize: 8192,
      hasUv: true,
      meshDetails: [
        {
          name: "Frame",
          vertices: 220000,
          triangles: 350000,
          materialNames: ["PowdercoatA"],
          hasUv: true,
          visible: true,
        },
        {
          name: "Roof",
          vertices: 190000,
          triangles: 300000,
          materialNames: ["PowdercoatB"],
          hasUv: true,
          visible: true,
        },
      ],
      materialDetails: [
        { name: "PowdercoatA", meshRefs: ["Frame"] },
        { name: "PowdercoatB", meshRefs: ["Roof"] },
      ],
      duplicateMaterialGroups: [["PowdercoatA", "PowdercoatB"]],
    });

    expect(report.warnings).toContain(
      "Model exceeds the 15 MB storefront target.",
    );
    expect(report.warnings).toContain("Scene exceeds 500k triangles.");
    expect(
      report.suggestions?.some(
        (suggestion) =>
          suggestion.kind === "component" &&
          suggestion.meshRefs?.includes("Frame"),
      ),
    ).toBe(true);
    expect(
      report.suggestions?.some(
        (suggestion) =>
          suggestion.id === "merge-materials:PowdercoatA|PowdercoatB",
      ),
    ).toBe(true);
  });
  test("Decision Lens explains counterfactual option impact", () => {
    const lens = buildDecisionLens(graph, state);
    expect(lens.baselinePrice).toBe(2275);
    expect(lens.totals.choicesAnalyzed).toBe(2);

    const width = lens.attributes.find(
      (attribute) => attribute.attributeId === "width-choice",
    );
    const narrow = width?.choices.find((choice) => choice.choiceId === "w3");
    expect(narrow?.priceAfter).toBe(1750);
    expect(narrow?.priceDelta).toBe(-525);
    expect(narrow?.rulesReleased).toEqual([
      { id: "support-rule", name: "Large roof support" },
    ]);
    expect(narrow?.requirementsRemoved).toContain("center-support");
    expect(
      narrow?.productionRemoved.some((item) => item.sku === "SUPPORT-4M"),
    ).toBe(true);
    expect(narrow?.variantMatchesBefore).toContain(
      "gid://shopify/ProductVariant/4",
    );
    expect(narrow?.variantMatchesAfter).toHaveLength(0);
  });

  test("Decision Lens exposes actual-vs-expected rule evidence", () => {
    const lens = buildDecisionLens(graph, state);
    const supportRule = lens.ruleTrace.find(
      (rule) => rule.id === "support-rule",
    );
    const condition = supportRule?.when.conditions[0];
    expect(supportRule?.matched).toBe(true);
    expect(condition?.kind).toBe("condition");
    if (condition?.kind === "condition") {
      expect(condition.actual).toBe(4);
      expect(condition.expected).toBe(4);
      expect(condition.passed).toBe(true);
    }
  });
});

describe("rule diagnostics", () => {
  test("detects duplicate and conflicting rules with the same condition", async () => {
    const { analyzeRuleSet } = await import("./rule-diagnostics");
    const when = {
      kind: "group" as const,
      operator: "AND" as const,
      conditions: [
        {
          kind: "condition" as const,
          field: "attributes.finish",
          operator: "eq" as const,
          value: "black",
        },
      ],
    };
    const report = analyzeRuleSet([
      {
        id: "a",
        name: "Show guard",
        enabled: true,
        priority: 1,
        when,
        actions: [{ type: "show", target: "guard" }],
      },
      {
        id: "b",
        name: "Hide guard",
        enabled: true,
        priority: 2,
        when,
        actions: [{ type: "hide", target: "guard" }],
      },
    ]);
    expect(report.errors).toBe(1);
    expect(
      report.diagnostics.some((item) => item.title === "Conflicting actions"),
    ).toBe(true);
  });
});
