import type { ProductGraph } from "@configure3d/core";

type LegacyConfig = {
  productName?: string;
  basePrice?: number;
  currency?: string;
  modelFilename?: string | null;
  meshes?: Array<{
    name: string;
    visible?: boolean;
    color?: string | null;
    price?: number;
    finish?: string;
    requires?: string | null;
  }>;
  features?: {
    explode?: boolean;
    dimensions?: boolean;
    hotspots?: boolean;
    defaultCamera?: "iso" | "front" | "side" | "top";
  };
};

function id(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "part"
  );
}

export function legacyConfigToGraph(input: {
  productId: string;
  productName: string;
  currency: string;
  modelUrl?: string | null;
  config?: LegacyConfig | null;
}): ProductGraph {
  const config = input.config ?? {};
  const meshes = config.meshes ?? [];
  return {
    schemaVersion: 1,
    product: {
      id: input.productId,
      name: config.productName || input.productName,
      shopifyProductId: input.productId,
      currency: config.currency || input.currency,
      unitSystem: "metric",
    },
    model: {
      sourceUrl: input.modelUrl ?? null,
      originalFilename: config.modelFilename ?? null,
      report: null,
    },
    components: meshes.map((mesh, index) => ({
      id: `component-${id(mesh.name)}-${index + 1}`,
      name: mesh.name,
      kind: "mesh_group",
      meshRefs: [mesh.name],
      configurable: true,
      children: [],
      metadata: {
        defaultVisible: mesh.visible !== false,
        color: mesh.color ?? null,
        price: Number(mesh.price ?? 0),
        finish: mesh.finish ?? "original",
        requires: mesh.requires ?? null,
      },
    })),
    materialSlots: meshes
      .filter((mesh) => mesh.color)
      .map((mesh, index) => ({
        id: `material-slot-${id(mesh.name)}-${index + 1}`,
        name: mesh.name,
        meshRefs: [mesh.name],
        allowedMaterialIds: [],
        defaultMaterialId: null,
      })),
    attributes: meshes.map((mesh, index) => ({
      id: `option-${id(mesh.name)}-${index + 1}`,
      label: mesh.name,
      type: "checkbox",
      path: `visibility.${mesh.name}`,
      defaultValue: mesh.visible !== false,
    })),
    rules: meshes
      .filter((mesh) => mesh.requires)
      .map((mesh, index) => ({
        id: `legacy-dependency-${index + 1}`,
        name: `${mesh.name} requires ${mesh.requires}`,
        enabled: true,
        priority: index,
        when: {
          kind: "group",
          operator: "AND",
          conditions: [
            {
              kind: "condition",
              field: `visibility.${mesh.requires}`,
              operator: "falsy",
            },
          ],
        },
        actions: [{ type: "hide", target: mesh.name }],
      })),
    pricing: {
      currency: config.currency || input.currency,
      base: { type: "literal", value: Number(config.basePrice ?? 0) },
      rules: meshes
        .filter((mesh) => Number(mesh.price ?? 0) !== 0)
        .map((mesh, index) => ({
          id: `legacy-price-${index + 1}`,
          name: mesh.name,
          enabled: true,
          when: {
            kind: "group",
            operator: "AND",
            conditions: [
              {
                kind: "condition",
                field: `visibility.${mesh.name}`,
                operator: "truthy",
              },
            ],
          },
          amount: { type: "literal", value: Number(mesh.price ?? 0) },
          mode: "add",
        })),
    },
    commerce: { variantMappings: [], marketAware: true, b2bAware: false },
    production: { bomRules: [], metadata: {} },
    experience: {
      defaultCamera: config.features?.defaultCamera ?? "iso",
      explode: config.features?.explode !== false,
      dimensions: config.features?.dimensions !== false,
      hotspots: config.features?.hotspots !== false,
    },
  };
}

export function graphToLegacyConfig(graph: ProductGraph) {
  const meshes = graph.components.flatMap((component) => {
    if (component.kind !== "mesh_group") return [];
    return component.meshRefs.map((meshName) => ({
      name: meshName,
      visible: component.metadata?.defaultVisible !== false,
      color:
        typeof component.metadata?.color === "string"
          ? component.metadata.color
          : null,
      price:
        typeof component.metadata?.price === "number"
          ? component.metadata.price
          : 0,
      finish:
        typeof component.metadata?.finish === "string"
          ? component.metadata.finish
          : "original",
      requires:
        typeof component.metadata?.requires === "string"
          ? component.metadata.requires
          : null,
    }));
  });
  const basePrice =
    graph.pricing.base.type === "literal" ? graph.pricing.base.value : 0;
  return {
    schemaVersion: 3,
    productName: graph.product.name,
    basePrice,
    currency: graph.pricing.currency,
    modelFilename: graph.model.originalFilename ?? null,
    meshes,
    features: {
      explode: graph.experience.explode,
      dimensions: graph.experience.dimensions,
      hotspots: graph.experience.hotspots,
      defaultCamera: graph.experience.defaultCamera,
      dimensionUnit: graph.product.unitSystem === "imperial" ? "in" : "m",
      dimensionScale: 1,
    },
  };
}
