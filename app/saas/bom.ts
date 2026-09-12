import type { ProductGraph } from "../domain/product-graph";
import { buildPersonalizationProductionSummary } from "@configure3d/core/personalization";

export type BomItem = {
  componentId: string;
  name: string;
  sku: string | null;
  kind: string;
  quantity: number;
  meshRefs: string[];
  configurable: boolean;
  metadata: Record<string, string | number | boolean | null>;
};

function flatten(
  nodes: ProductGraph["components"],
): ProductGraph["components"] {
  return nodes.flatMap((node) => [node, ...flatten(node.children)]);
}

export function buildBom(graph: ProductGraph) {
  const items: BomItem[] = flatten(graph.components).map((component) => ({
    componentId: component.id,
    name: component.name,
    sku: component.sku ?? null,
    kind: component.kind,
    quantity: 1,
    meshRefs: component.meshRefs,
    configurable: component.configurable,
    metadata: (component.metadata ?? {}) as BomItem["metadata"],
  }));
  return {
    schemaVersion: 1,
    product: graph.product,
    generatedAt: new Date().toISOString(),
    items,
    materialSlots: graph.materialSlots.map((slot) => ({
      id: slot.id,
      name: slot.name,
      meshRefs: slot.meshRefs,
      defaultMaterialId: slot.defaultMaterialId ?? null,
    })),
    productionAttributes: graph.attributes
      .filter((attribute) => attribute.productionKey)
      .map((attribute) => ({
        id: attribute.id,
        label: attribute.label,
        productionKey: attribute.productionKey,
        defaultValue: attribute.defaultValue ?? null,
      })),
    personalizationZones: buildPersonalizationProductionSummary(graph),
  };
}
