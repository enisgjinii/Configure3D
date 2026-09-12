import type { ProductGraph } from "@configure3d/core";
import { buildDecisionLens } from "@configure3d/core/decision-intelligence";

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
    ar?: {
      enabled?: boolean;
      placement?: "floor";
      scale?: number;
      iosUsdzUrl?: string | null;
    };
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
    personalization: { zones: [] },
    production: { bomRules: [], metadata: {} },
    experience: {
      defaultCamera: config.features?.defaultCamera ?? "iso",
      explode: config.features?.explode !== false,
      dimensions: config.features?.dimensions !== false,
      hotspots: config.features?.hotspots !== false,
      ar: {
        enabled: config.features?.ar?.enabled === true,
        placement: "floor",
        scale:
          typeof config.features?.ar?.scale === "number" &&
          Number.isFinite(config.features.ar.scale)
            ? config.features.ar.scale
            : 1,
        iosUsdzUrl: config.features?.ar?.iosUsdzUrl ?? null,
      },
    },
  };
}

function flattenGraphComponents(
  nodes: ProductGraph["components"],
): ProductGraph["components"] {
  return nodes.flatMap((node) => [
    node,
    ...flattenGraphComponents(node.children),
  ]);
}

function buildStorefrontDecisionLens(graph: ProductGraph) {
  const report = buildDecisionLens(graph);
  const componentNames = new Map(
    flattenGraphComponents(graph.components).map((component) => [
      component.id,
      component.name,
    ]),
  );
  const labelTarget = (target: string) => componentNames.get(target) ?? target;

  const attributes = report.attributes.slice(0, 12).map((attribute) => ({
    id: attribute.attributeId,
    label: attribute.attributeLabel,
    choices: attribute.choices.slice(0, 12).map((choice) => {
      const consequences: string[] = [];
      for (const target of choice.requirementsAdded) {
        consequences.push(`Requires ${labelTarget(target)}`);
      }
      for (const target of choice.requirementsRemoved) {
        consequences.push(`No longer requires ${labelTarget(target)}`);
      }
      for (const effect of choice.effects) {
        if (effect.kind === "visible") {
          consequences.push(
            `${effect.after ? "Shows" : "Hides"} ${labelTarget(effect.target)}`,
          );
        } else if (effect.kind === "enabled") {
          consequences.push(
            `${effect.after ? "Enables" : "Disables"} ${labelTarget(effect.target)}`,
          );
        }
      }
      if (choice.productionAdded.length || choice.productionRemoved.length) {
        consequences.push("Changes the included production parts");
      }
      return {
        id: choice.choiceId,
        label: choice.choiceLabel,
        priceDelta: choice.priceDelta,
        priceAfter: choice.priceAfter,
        consequences: [...new Set(consequences)].slice(0, 4),
      };
    }),
  }));

  return attributes.length
    ? {
        baselinePrice: report.baselinePrice,
        currency: report.currency,
        attributes,
      }
    : undefined;
}

export function graphToLegacyConfig(graph: ProductGraph) {
  const allComponents = flattenGraphComponents(graph.components);
  const meshes = allComponents.flatMap((component) => {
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
  const runtimeTypes = new Set([
    "color",
    "material",
    "component",
    "dropdown",
    "buttons",
    "image_swatches",
    "text",
    "number",
    "checkbox",
  ]);
  const scalarValue = (value: unknown) =>
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean";
  const customerChoices = graph.attributes
    .filter(
      (attribute) =>
        runtimeTypes.has(attribute.type) &&
        /^attributes\.[A-Za-z0-9_-]+$/.test(attribute.path),
    )
    .map((attribute) => ({
      id: attribute.id,
      label: attribute.label,
      type: attribute.type,
      path: attribute.path,
      required: attribute.required === true,
      defaultValue: scalarValue(attribute.defaultValue)
        ? attribute.defaultValue
        : undefined,
      min: attribute.min,
      max: attribute.max,
      step: attribute.step,
      unit: attribute.unit,
      choices: (attribute.choices ?? [])
        .filter((choice) => scalarValue(choice.value))
        .map((choice) => ({
          id: choice.id,
          label: choice.label,
          value: choice.value,
          thumbnailUrl: choice.thumbnailUrl ?? null,
        })),
    }));
  const componentTargets = Object.fromEntries(
    allComponents
      .filter((component) => component.meshRefs.length)
      .map((component) => [component.id, component.meshRefs]),
  );
  const componentLabels = Object.fromEntries(
    allComponents.map((component) => [component.id, component.name]),
  );
  const personalization = {
    zones: (graph.personalization?.zones ?? []).map((zone) => ({
      id: zone.id,
      name: zone.name,
      widthMm: zone.widthMm,
      heightMm: zone.heightMm,
      bleedMm: zone.bleedMm,
      dpi: zone.dpi,
      safeArea: zone.safeArea,
      backgroundColor: zone.backgroundColor ?? null,
      layers: zone.layers.map((layer) =>
        layer.type === "text"
          ? {
              id: layer.id,
              type: layer.type,
              label: layer.label,
              xMm: layer.xMm,
              yMm: layer.yMm,
              widthMm: layer.widthMm,
              heightMm: layer.heightMm,
              rotationDeg: layer.rotationDeg,
              opacity: layer.opacity,
              zIndex: layer.zIndex,
              defaultText: layer.defaultText,
              fontFamily: layer.fontFamily,
              fontSizeMm: layer.fontSizeMm,
              color: layer.color,
              align: layer.align,
            }
          : layer.type === "image"
            ? {
                id: layer.id,
                type: layer.type,
                label: layer.label,
                xMm: layer.xMm,
                yMm: layer.yMm,
                widthMm: layer.widthMm,
                heightMm: layer.heightMm,
                rotationDeg: layer.rotationDeg,
                opacity: layer.opacity,
                zIndex: layer.zIndex,
                sourceUrl: layer.sourceUrl,
                fit: layer.fit,
              }
            : {
                id: layer.id,
                type: layer.type,
                label: layer.label,
                xMm: layer.xMm,
                yMm: layer.yMm,
                widthMm: layer.widthMm,
                heightMm: layer.heightMm,
                rotationDeg: layer.rotationDeg,
                opacity: layer.opacity,
                zIndex: layer.zIndex,
                fit: layer.fit,
                maxFileSizeBytes: layer.maxFileSizeBytes,
              },
      ),
    })),
  };
  return {
    schemaVersion: 4,
    productName: graph.product.name,
    basePrice,
    currency: graph.pricing.currency,
    modelFilename: graph.model.originalFilename ?? null,
    decisionLens: buildStorefrontDecisionLens(graph),
    customerChoices,
    componentTargets,
    componentLabels,
    personalization,
    meshes,
    features: {
      explode: graph.experience.explode,
      dimensions: graph.experience.dimensions,
      hotspots: graph.experience.hotspots,
      defaultCamera: graph.experience.defaultCamera,
      dimensionUnit: graph.product.unitSystem === "imperial" ? "in" : "m",
      dimensionScale: 1,
      ar: {
        enabled: graph.experience.ar?.enabled === true,
        placement: "floor",
        scale: graph.experience.ar?.scale ?? 1,
        iosUsdzUrl: graph.experience.ar?.iosUsdzUrl ?? null,
      },
    },
  };
}
