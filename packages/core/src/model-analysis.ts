import type { ModelAnalysisSuggestion, ModelReport } from "./types";

function suggestion(
  id: string,
  kind: ModelAnalysisSuggestion["kind"],
  title: string,
  detail: string,
  confidence: ModelAnalysisSuggestion["confidence"],
  extra: Pick<ModelAnalysisSuggestion, "meshRefs" | "materialNames"> = {},
): ModelAnalysisSuggestion {
  return { id, kind, title, detail, confidence, ...extra };
}

export function withDeterministicModelInsights(input: ModelReport): ModelReport {
  const warnings = new Set(input.warnings ?? []);
  const suggestions: ModelAnalysisSuggestion[] = [];

  if (input.fileSizeBytes && input.fileSizeBytes > 15 * 1024 * 1024) {
    warnings.add("Model exceeds the 15 MB storefront target.");
    suggestions.push(
      suggestion(
        "optimize:file-size",
        "optimization",
        "Create a web-optimized model",
        "Compress geometry and textures before publishing to reduce storefront load time.",
        "high",
      ),
    );
  }

  if (input.triangles > 500_000) {
    warnings.add("Scene exceeds 500k triangles.");
    suggestions.push(
      suggestion(
        "optimize:triangles",
        "optimization",
        "Reduce polygon count",
        "Generate a mobile-friendly copy or LOD strategy for this asset.",
        "high",
      ),
    );
  }

  if ((input.maxTextureSize ?? 0) > 4096) {
    warnings.add(`${input.maxTextureSize}px texture detected.`);
    suggestions.push(
      suggestion(
        "optimize:textures",
        "optimization",
        "Resize oversized textures",
        "Keep storefront textures at 4K or below and prefer compressed GPU texture formats where possible.",
        "high",
      ),
    );
  }

  if (input.meshes > 0 && input.hasUv === false) {
    warnings.add("No UV coordinates were detected on the model meshes.");
  }

  for (const mesh of (input.meshDetails ?? []).slice(0, 20)) {
    suggestions.push(
      suggestion(
        `component:${mesh.name}`,
        "component",
        `Make ${mesh.name} configurable`,
        `${mesh.triangles.toLocaleString()} triangles · ${mesh.materialNames.length || 0} material assignment(s).`,
        "high",
        { meshRefs: [mesh.name], materialNames: mesh.materialNames },
      ),
    );
  }

  for (const material of (input.materialDetails ?? []).slice(0, 20)) {
    if (!material.meshRefs.length) continue;
    suggestions.push(
      suggestion(
        `material-slot:${material.name}`,
        "material_slot",
        `Create material slot for ${material.name}`,
        `Used by ${material.meshRefs.length} mesh${material.meshRefs.length === 1 ? "" : "es"}; review before exposing it as a customer choice.`,
        material.meshRefs.length > 1 ? "high" : "medium",
        { meshRefs: material.meshRefs, materialNames: [material.name] },
      ),
    );
  }

  for (const group of input.duplicateMaterialGroups ?? []) {
    if (group.length < 2) continue;
    warnings.add(`Likely duplicate materials: ${group.join(", ")}.`);
    suggestions.push(
      suggestion(
        `merge-materials:${group.join("|")}`,
        "optimization",
        "Consolidate duplicate materials",
        `${group.join(", ")} share the same detected PBR signature and may be mergeable.`,
        "medium",
        { materialNames: group },
      ),
    );
  }

  return {
    ...input,
    warnings: [...warnings],
    suggestions: suggestions.slice(0, 40),
  };
}
