import { describe, expect, test } from "vitest";
import {
  compileCommerceSnapshot,
  evaluateCommerceSnapshot,
  evaluatePricing,
  evaluateRules,
  runQa,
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
  attributes: [],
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
  commerce: { variantMappings: [], marketAware: true, b2bAware: false },
  production: { bomRules: [], metadata: {} },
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
});
