import type { ProductGraph, QaIssue, QaReport, RuleGroup } from "./types";
import {
  layerInsideSafeArea,
  personalizationSafeRect,
} from "./personalization";

function collectConditionFields(group: RuleGroup): string[] {
  return group.conditions.flatMap((entry) =>
    entry.kind === "group" ? collectConditionFields(entry) : [entry.field],
  );
}

function walkComponents(graph: ProductGraph) {
  const result: string[] = [];
  const walk = (nodes: ProductGraph["components"]) =>
    nodes.forEach((node) => {
      result.push(node.id);
      walk(node.children);
    });
  walk(graph.components);
  return result;
}

export function runQa(graph: ProductGraph): QaReport {
  const issues: QaIssue[] = [];
  const ids = new Set<string>();
  const register = (id: string, area: QaIssue["area"]) => {
    if (ids.has(id))
      issues.push({
        id: `duplicate:${id}`,
        severity: "error",
        area,
        message: `Duplicate ID: ${id}`,
        fix: "Rename one of the duplicated entities.",
      });
    ids.add(id);
  };
  walkComponents(graph).forEach((id) => register(id, "components"));
  graph.attributes.forEach((item) => register(item.id, "options"));
  graph.materialSlots.forEach((item) => register(item.id, "materials"));
  graph.rules.forEach((item) => register(item.id, "rules"));
  graph.pricing.rules.forEach((item) => register(item.id, "pricing"));
  (graph.personalization?.zones ?? []).forEach((zone) => {
    register(zone.id, "personalization");
    zone.layers.forEach((layer) => register(layer.id, "personalization"));
  });

  if (!graph.model.sourceUrl)
    issues.push({
      id: "model:missing",
      severity: "warning",
      area: "model",
      message: "No model is attached to this graph.",
      fix: "Upload a GLB/GLTF asset.",
    });
  const report = graph.model.report;
  if (report?.fileSizeBytes && report.fileSizeBytes > 15 * 1024 * 1024)
    issues.push({
      id: "model:size",
      severity: "warning",
      area: "model",
      message: "Model is larger than 15 MB.",
      fix: "Run web optimization before publishing.",
    });
  if (report?.triangles && report.triangles > 500_000)
    issues.push({
      id: "model:triangles",
      severity: "warning",
      area: "model",
      message: `Scene contains ${report.triangles.toLocaleString()} triangles.`,
      fix: "Generate a mobile-friendly optimized copy or LODs.",
    });
  if (
    graph.experience.ar?.enabled &&
    report?.fileSizeBytes &&
    report.fileSizeBytes > 10 * 1024 * 1024
  )
    issues.push({
      id: "ar:model-size",
      severity: "warning",
      area: "model",
      message: "AR is enabled with a model larger than 10 MB.",
      fix: "Use the optimized/mobile GLB before AR launch to reduce camera-session load time.",
    });
  if (report?.maxTextureSize && report.maxTextureSize > 4096)
    issues.push({
      id: "model:texture-size",
      severity: "warning",
      area: "model",
      message: `${report.maxTextureSize}px texture detected.`,
      fix: "Use 2K/4K textures and KTX2 for mobile.",
    });

  const knownRoots = new Set([
    "attributes",
    "components",
    "materials",
    "dimensions",
    "visibility",
    "quantities",
  ]);
  graph.rules.forEach((rule) =>
    collectConditionFields(rule.when).forEach((field) => {
      const root = field.split(".")[0];
      if (!knownRoots.has(root))
        issues.push({
          id: `rule-field:${rule.id}:${field}`,
          severity: "error",
          area: "rules",
          message: `${rule.name} references unsupported field ${field}.`,
          fix: "Select a field from the product graph.",
        });
    }),
  );

  graph.materialSlots.forEach((slot) => {
    if (!slot.meshRefs.length)
      issues.push({
        id: `material-slot:${slot.id}`,
        severity: "warning",
        area: "materials",
        message: `${slot.name} is not assigned to any mesh.`,
        fix: "Assign one or more mesh references.",
      });
  });
  (graph.personalization?.zones ?? []).forEach((zone) => {
    const safe = personalizationSafeRect(zone);
    if (safe.width <= 0 || safe.height <= 0) {
      issues.push({
        id: `personalization:safe-area:${zone.id}`,
        severity: "error",
        area: "personalization",
        message: `${zone.name} has no usable safe print area.`,
        fix: "Reduce the safe-area margins or increase the print-area dimensions.",
      });
    }
    if (zone.dpi < 150) {
      issues.push({
        id: `personalization:dpi:${zone.id}`,
        severity: "warning",
        area: "personalization",
        message: `${zone.name} is configured at ${zone.dpi} DPI.`,
        fix: "Use 300 DPI for most print production unless your supplier specifies otherwise.",
      });
    }
    zone.layers.forEach((layer) => {
      if (!layerInsideSafeArea(zone, layer)) {
        issues.push({
          id: `personalization:unsafe:${zone.id}:${layer.id}`,
          severity: "warning",
          area: "personalization",
          message: `${layer.label} extends outside the safe print area in ${zone.name}.`,
          fix: "Reposition or resize the layer, or deliberately approve the placement with your print supplier.",
        });
      }
      if (layer.type === "image" && !layer.sourceUrl) {
        issues.push({
          id: `personalization:image:${zone.id}:${layer.id}`,
          severity: "error",
          area: "personalization",
          message: `${layer.label} has no source image.`,
          fix: "Upload the logo or artwork again.",
        });
      }
    });
  });

  graph.commerce.variantMappings.forEach((mapping) => {
    if (!mapping.shopifyVariantId.startsWith("gid://shopify/ProductVariant/"))
      issues.push({
        id: `commerce:${mapping.id}`,
        severity: "error",
        area: "commerce",
        message: "Invalid Shopify variant mapping.",
        fix: "Re-select the Shopify variant.",
      });
  });

  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.filter(
    (issue) => issue.severity === "warning",
  ).length;
  const score = Math.max(0, 100 - errors * 25 - warnings * 7);
  return {
    valid: errors === 0,
    score,
    issues,
    checkedAt: new Date().toISOString(),
  };
}
