import type { ProductGraph } from "./types";
import { analyzeRuleSet } from "./rule-diagnostics";

export type SetupSuggestionKind =
  | "create_parts_from_model"
  | "create_finish_slots_from_model"
  | "add_customer_choices"
  | "set_base_price"
  | "review_rules"
  | "optimize_model";

export type SetupSuggestion = {
  id: string;
  kind: SetupSuggestionKind;
  title: string;
  detail: string;
  confidence: "high" | "medium";
  actionable: boolean;
  count?: number;
  hrefSection?:
    "3d" | "components" | "materials" | "options" | "rules" | "pricing";
};

function humanize(value: string) {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function getModelPartCandidates(graph: ProductGraph) {
  const existingMeshRefs = new Set(
    graph.components.flatMap(function flatten(node): string[] {
      return [...node.meshRefs, ...node.children.flatMap(flatten)];
    }),
  );
  const seen = new Set<string>();
  return (graph.model.report?.meshDetails ?? [])
    .filter((mesh) => mesh.name && !existingMeshRefs.has(mesh.name))
    .filter((mesh) => {
      if (seen.has(mesh.name)) return false;
      seen.add(mesh.name);
      return true;
    })
    .map((mesh) => ({
      name: humanize(mesh.name) || mesh.name,
      meshRef: mesh.name,
      triangles: mesh.triangles,
      materialNames: mesh.materialNames,
      visible: mesh.visible,
    }));
}

export function getMaterialSlotCandidates(graph: ProductGraph) {
  const existingNames = new Set(
    graph.materialSlots.map((slot) => slot.name.toLowerCase()),
  );
  const existingMeshes = new Set(
    graph.materialSlots.flatMap((slot) => slot.meshRefs),
  );
  const seen = new Set<string>();
  return (graph.model.report?.materialDetails ?? [])
    .filter((material) => material.name)
    .filter((material) => {
      const key = material.name.toLowerCase();
      if (seen.has(key) || existingNames.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((material) => ({
      name: humanize(material.name) || material.name,
      sourceMaterialName: material.name,
      meshRefs: material.meshRefs.filter((mesh) => !existingMeshes.has(mesh)),
      color: material.color ?? null,
      roughness: material.roughness ?? null,
      metalness: material.metalness ?? null,
    }))
    .filter((candidate) => candidate.meshRefs.length > 0);
}

export function buildSetupSuggestions(graph: ProductGraph): SetupSuggestion[] {
  const suggestions: SetupSuggestion[] = [];
  const parts = getModelPartCandidates(graph);
  const materials = getMaterialSlotCandidates(graph);
  const rules = analyzeRuleSet(graph.rules);
  const basePrice =
    graph.pricing.base.type === "literal" ? graph.pricing.base.value : null;
  const report = graph.model.report;

  if (parts.length) {
    suggestions.push({
      id: "parts-from-model",
      kind: "create_parts_from_model",
      title: `Create ${parts.length} product part${parts.length === 1 ? "" : "s"} from the 3D model`,
      detail:
        parts.length <= 80
          ? "The model analysis found meshes that are not mapped to Parts yet. Review and create them without typing mesh IDs manually."
          : "The model has more than 80 unmapped meshes. Review the model structure before creating Parts in bulk.",
      confidence: "high",
      actionable: parts.length <= 80,
      count: parts.length,
      hrefSection: "components",
    });
  }

  if (materials.length) {
    suggestions.push({
      id: "finishes-from-model",
      kind: "create_finish_slots_from_model",
      title: `Create ${materials.length} finish slot${materials.length === 1 ? "" : "s"} from detected materials`,
      detail:
        materials.length <= 40
          ? "Detected model materials can become merchant-friendly Finish slots while preserving their exact mesh mappings."
          : "The model has more than 40 unmapped materials. Review them before creating Finish slots in bulk.",
      confidence: "high",
      actionable: materials.length <= 40,
      count: materials.length,
      hrefSection: "materials",
    });
  }

  if (!graph.attributes.length) {
    suggestions.push({
      id: "add-customer-choices",
      kind: "add_customer_choices",
      title: "Add the first customer choice",
      detail:
        "Customers cannot customize anything yet. Start with a simple choice such as color, size, finish, text, or yes/no. Use Personalization for merchant-approved artwork and print areas.",
      confidence: "high",
      actionable: false,
      hrefSection: "options",
    });
  }

  if (basePrice === 0) {
    suggestions.push({
      id: "set-base-price",
      kind: "set_base_price",
      title: "Confirm the configured base price",
      detail:
        "The Product Graph currently starts at 0. Set a base price before using dynamic price rules or quote totals.",
      confidence: "high",
      actionable: false,
      hrefSection: "pricing",
    });
  }

  if (rules.errors || rules.warnings) {
    suggestions.push({
      id: "review-rules",
      kind: "review_rules",
      title: "Review rule logic before publishing",
      detail: `${rules.errors} conflict${rules.errors === 1 ? "" : "s"} and ${rules.warnings} warning${rules.warnings === 1 ? "" : "s"} need merchant review.`,
      confidence: "high",
      actionable: false,
      hrefSection: "rules",
    });
  }

  const modelNeedsOptimization = Boolean(
    report &&
    ((report.fileSizeBytes ?? 0) > 15 * 1024 * 1024 ||
      report.triangles > 500_000 ||
      (report.maxTextureSize ?? 0) > 4096 ||
      (report.warnings?.length ?? 0) > 0),
  );
  if (modelNeedsOptimization) {
    suggestions.push({
      id: "optimize-model",
      kind: "optimize_model",
      title: "Review model performance before launch",
      detail:
        "Model analysis found one or more performance risks. Review the health report or generate a safe runtime derivative while preserving the original.",
      confidence: "medium",
      actionable: false,
      hrefSection: "3d",
    });
  }

  return suggestions;
}
