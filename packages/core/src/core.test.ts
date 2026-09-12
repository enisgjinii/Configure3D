import { describe, expect, test } from "vitest";
import {
  buildDecisionLens,
  compileCommerceSnapshot,
  evaluateCommerceSnapshot,
  evaluatePricing,
  evaluateRules,
  productGraphSchema,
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

  test("commerce snapshot represents discounts without a negative fee line", () => {
    const discounted: ProductGraph = structuredClone(graph);
    discounted.rules = [
      {
        id: "discount",
        name: "Discount",
        enabled: true,
        priority: 0,
        when: {
          kind: "group",
          operator: "AND",
          conditions: [
            {
              kind: "condition",
              field: "attributes.promo",
              operator: "eq",
              value: true,
            },
          ],
        },
        actions: [{ type: "price_adjustment", amount: -150 }],
      },
    ];
    discounted.pricing = {
      currency: "EUR",
      base: { type: "literal", value: 1000 },
      rules: [],
    };
    const snapshot = compileCommerceSnapshot(discounted);
    const result = evaluateCommerceSnapshot(snapshot, {
      ...state,
      attributes: { promo: true },
    });
    expect(result.base).toBe(1000);
    expect(result.lineBase).toBe(850);
    expect(result.extra).toBe(0);
    expect(result.total).toBe(850);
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

describe("deterministic setup assistance", () => {
  test("suggests model-backed parts and finish slots without mutating the graph", async () => {
    const {
      buildSetupSuggestions,
      getModelPartCandidates,
      getMaterialSlotCandidates,
    } = await import("./setup-assistance");
    const candidateGraph = structuredClone(graph);
    candidateGraph.components = [];
    candidateGraph.materialSlots = [];
    candidateGraph.attributes = [];
    candidateGraph.pricing.base = { type: "literal", value: 0 };
    candidateGraph.model.report = {
      meshes: 2,
      materials: 1,
      triangles: 1200,
      animations: 0,
      meshDetails: [
        {
          name: "center_support",
          vertices: 100,
          triangles: 200,
          materialNames: ["powder_black"],
          hasUv: true,
          visible: true,
        },
        {
          name: "roof_panel",
          vertices: 400,
          triangles: 1000,
          materialNames: ["powder_black"],
          hasUv: true,
          visible: true,
        },
      ],
      materialDetails: [
        {
          name: "powder_black",
          meshRefs: ["center_support", "roof_panel"],
        },
      ],
    };
    const before = JSON.stringify(candidateGraph);
    expect(getModelPartCandidates(candidateGraph)).toHaveLength(2);
    expect(getMaterialSlotCandidates(candidateGraph)).toHaveLength(1);
    const suggestions = buildSetupSuggestions(candidateGraph);
    expect(
      suggestions.some((item) => item.kind === "create_parts_from_model"),
    ).toBe(true);
    expect(
      suggestions.some(
        (item) => item.kind === "create_finish_slots_from_model",
      ),
    ).toBe(true);
    expect(
      suggestions.some((item) => item.kind === "add_customer_choices"),
    ).toBe(true);
    expect(suggestions.some((item) => item.kind === "set_base_price")).toBe(
      true,
    );
    expect(JSON.stringify(candidateGraph)).toBe(before);
  });
});

describe("2D personalization", () => {
  test("renders millimeter SVG safely and reports safe-area placement", async () => {
    const { renderPersonalizationSvg, layerInsideSafeArea } =
      await import("./personalization");
    const zone = {
      id: "front-print",
      name: "Front print",
      widthMm: 100,
      heightMm: 80,
      bleedMm: 3,
      dpi: 300,
      safeArea: { topMm: 5, rightMm: 5, bottomMm: 5, leftMm: 5 },
      targetMeshRefs: ["Front"],
      layers: [
        {
          id: "name",
          type: "text" as const,
          label: "Player name",
          xMm: 10,
          yMm: 10,
          widthMm: 80,
          heightMm: 12,
          rotationDeg: 0,
          opacity: 1,
          zIndex: 1,
          defaultText: "A&B <10>",
          fontFamily: "Arial",
          fontSizeMm: 8,
          color: "#111111",
          align: "center" as const,
        },
      ],
    };
    expect(layerInsideSafeArea(zone, zone.layers[0])).toBe(true);
    const svg = renderPersonalizationSvg(zone, { includeGuides: true });
    expect(svg).toContain('width="106mm"');
    expect(svg).toContain("A&amp;B &lt;10&gt;");
    expect(svg).toContain("stroke-dasharray");
  });
});

describe("customer artwork personalization", () => {
  test("keeps customer upload slots deterministic and renders supplied artwork", async () => {
    const { buildPersonalizationProductionSummary, renderPersonalizationSvg } =
      await import("./personalization");
    const candidate = structuredClone(graph);
    candidate.personalization = {
      zones: [
        {
          id: "sign-face",
          name: "Sign face",
          widthMm: 200,
          heightMm: 100,
          bleedMm: 3,
          dpi: 300,
          safeArea: { topMm: 5, rightMm: 5, bottomMm: 5, leftMm: 5 },
          targetMeshRefs: ["Face"],
          layers: [
            {
              id: "customer-logo",
              type: "customer_image",
              label: "Upload your logo",
              xMm: 20,
              yMm: 15,
              widthMm: 160,
              heightMm: 70,
              rotationDeg: 0,
              opacity: 1,
              zIndex: 1,
              fit: "contain",
              maxFileSizeBytes: 8 * 1024 * 1024,
            },
          ],
        },
      ],
    };
    const summary = buildPersonalizationProductionSummary(candidate);
    expect(summary[0].layers[0]).toMatchObject({
      type: "customer_image",
      customerUpload: true,
      maxFileSizeBytes: 8 * 1024 * 1024,
    });
    const withoutArtwork = renderPersonalizationSvg(
      candidate.personalization.zones[0],
    );
    expect(withoutArtwork).not.toContain("customer-logo.png");
    const withArtwork = renderPersonalizationSvg(
      candidate.personalization.zones[0],
      {
        values: {
          "customer-logo": "https://cdn.shopify.com/customer-logo.png",
        },
      },
    );
    expect(withArtwork).toContain("https://cdn.shopify.com/customer-logo.png");
  });
});

describe("AR experience", () => {
  test("keeps AR backward-compatible and flags heavy AR models", () => {
    const candidate = structuredClone(graph);
    candidate.model.report = {
      meshes: 8,
      materials: 4,
      triangles: 120000,
      animations: 0,
      fileSizeBytes: 11 * 1024 * 1024,
    };
    candidate.experience.ar = {
      enabled: true,
      placement: "floor",
      scale: 1,
      iosUsdzUrl: "https://cdn.shopify.com/files/product.usdz",
    };
    const parsed = productGraphSchema.parse(candidate);
    expect(parsed.experience.ar?.enabled).toBe(true);
    expect(
      runQa(candidate).issues.some((issue) => issue.id === "ar:model-size"),
    ).toBe(true);

    const legacyCandidate = structuredClone(graph);
    delete legacyCandidate.experience.ar;
    expect(
      productGraphSchema.parse(legacyCandidate).experience.ar,
    ).toBeUndefined();
  });
});

describe("configurator templates", () => {
  test("applies templates additively without overwriting product logic", async () => {
    const { applyConfiguratorTemplate } = await import("./templates");
    const candidate = structuredClone(graph);
    const beforeRules = JSON.stringify(candidate.rules);
    const beforePricing = JSON.stringify(candidate.pricing);
    const beforeCommerce = JSON.stringify(candidate.commerce);
    const first = applyConfiguratorTemplate(candidate, "pergola");
    expect(first.added.length).toBe(5);
    expect(
      first.graph.attributes.some(
        (item) => item.path === "attributes.roof-system",
      ),
    ).toBe(true);
    expect(first.graph.production.metadata.configure3dTemplate).toBe("pergola");
    expect(JSON.stringify(first.graph.rules)).toBe(beforeRules);
    expect(JSON.stringify(first.graph.pricing)).toBe(beforePricing);
    expect(JSON.stringify(first.graph.commerce)).toBe(beforeCommerce);

    const second = applyConfiguratorTemplate(first.graph, "pergola");
    expect(second.added).toHaveLength(0);
    expect(second.skipped.length).toBe(5);
    expect(second.graph.attributes.length).toBe(first.graph.attributes.length);
  });

  test("applies a frozen template definition without registry lookup", async () => {
    const { applyConfiguratorTemplateDefinition } = await import("./templates");
    const candidate = structuredClone(graph);
    const result = applyConfiguratorTemplateDefinition(candidate, {
      id: "pergola",
      name: "Shared Pergola v1",
      category: "Shared",
      description: "Frozen organization snapshot",
      bestFor: "Organization stores",
      options: [
        {
          key: "shared-finish",
          label: "Shared finish",
          type: "color",
          choices: ["Black", "White"],
        },
      ],
    });
    expect(result.added).toEqual(["Shared finish"]);
    expect(
      result.graph.attributes.some(
        (item) => item.path === "attributes.shared-finish",
      ),
    ).toBe(true);
  });
});
