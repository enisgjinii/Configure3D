import { useEffect, useMemo } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { data, Form, Link, useActionData, useLoaderData } from "react-router";
import "../product-workspace.css";
import {
  buildDecisionLens,
  type DecisionGroupTrace,
} from "@configure3d/core/decision-intelligence";
import { analyzeRuleSet } from "@configure3d/core/rule-diagnostics";
import {
  buildSetupSuggestions,
  getMaterialSlotCandidates,
  getModelPartCandidates,
} from "@configure3d/core/setup-assistance";
import type { RuleOperator } from "@configure3d/core/types";
import { invalidateClientRouteCache } from "../lib/client-route-cache";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { getBillingState } from "../saas/merchant.server";
import {
  invalidateAdminRouteData,
  loadAdminRouteData,
} from "../lib/admin-route-cache.server";
import {
  compileCommerceSnapshot,
  graphToLegacyConfig,
  productGraphSchema,
  publishDraft,
  rollbackToVersion,
  runQa,
  saveDraftGraph,
  type ProductGraph,
  type ProductRule,
} from "../domain/product-graph";

const SECTIONS = [
  ["overview", "Overview"],
  ["setup", "Setup Guide"],
  ["builder", "Builder"],
  ["3d", "3D"],
  ["materials", "Finishes"],
  ["components", "Parts"],
  ["options", "Customer choices"],
  ["intelligence", "Decision Lens"],
  ["rules", "Rules"],
  ["pricing", "Pricing"],
  ["commerce", "Commerce"],
  ["production", "Production"],
  ["analytics", "Analytics"],
  ["health", "Health"],
  ["settings", "Settings"],
] as const;

const SECTION_GROUPS = [
  {
    label: "Configure",
    items: [
      "overview",
      "setup",
      "builder",
      "3d",
      "components",
      "materials",
      "options",
    ],
  },
  {
    label: "Logic & commerce",
    items: ["intelligence", "rules", "pricing", "commerce"],
  },
  {
    label: "Operations",
    items: ["production", "analytics", "health", "settings"],
  },
] as const;

const SECTION_DETAILS: Record<Section, { title: string; description: string }> =
  {
    overview: {
      title: "Overview",
      description:
        "Configuration health, product status, and the next work that matters.",
    },
    setup: {
      title: "Setup Guide",
      description:
        "Complete the product configuration workflow in the safest order, from model to publish.",
    },
    builder: {
      title: "Builder",
      description:
        "Move through the product setup workflow from model to publish.",
    },
    "3d": {
      title: "3D model",
      description:
        "Inspect geometry, materials, textures, and performance signals.",
    },
    materials: {
      title: "Finishes & materials",
      description:
        "Choose the colors and finishes shoppers can see, without needing to understand 3D material internals.",
    },
    components: {
      title: "Parts",
      description:
        "Organize the visible pieces of the product that shoppers can show, hide, swap, or configure.",
    },
    options: {
      title: "Customer choices",
      description:
        "Decide what shoppers can choose — colors, sizes, materials, text, uploads, add-ons, and more.",
    },
    intelligence: {
      title: "Decision Lens",
      description:
        "Simulate every choice before a shopper clicks it and explain pricing, rules, production, and variant consequences.",
    },
    rules: {
      title: "Rules",
      description:
        "Control compatibility, visibility, requirements, and conditional behavior.",
    },
    pricing: {
      title: "Pricing",
      description: "Manage base pricing and safe dynamic pricing expressions.",
    },
    commerce: {
      title: "Commerce",
      description:
        "Map the product graph to Shopify variants, markets, and B2B behavior.",
    },
    production: {
      title: "Production",
      description:
        "Prepare BOM rules and manufacturing metadata for configured orders.",
    },
    analytics: {
      title: "Analytics",
      description:
        "Understand configurator engagement and conversion across the funnel.",
    },
    health: {
      title: "Health",
      description:
        "Review publish blockers, warnings, and configuration integrity.",
    },
    settings: {
      title: "Settings",
      description:
        "Tune the storefront experience and manage configuration versions.",
    },
  };

type Section = (typeof SECTIONS)[number][0];

function actor(session: any) {
  return session.shop;
}

async function loadWorkspace(id: string, shop: string) {
  const product = await prisma.configuratorProduct.findFirst({
    where: { id, shop },
    select: {
      id: true,
      title: true,
      shopifyProductId: true,
      shopifyHandle: true,
      activeVersionId: true,
      versions: {
        where: { stage: "DRAFT" },
        orderBy: { versionNumber: "desc" },
        take: 1,
        select: {
          id: true,
          versionNumber: true,
          stage: true,
          graph: true,
          updatedAt: true,
        },
      },
      activeVersion: {
        select: {
          id: true,
          versionNumber: true,
          stage: true,
          graph: true,
          updatedAt: true,
        },
      },
    },
  });
  if (!product)
    throw new Response("Configurator product not found", { status: 404 });
  const draft = product.versions[0] ?? null;
  const source = draft ?? product.activeVersion;
  if (!source)
    throw new Response("No configuration version exists", { status: 409 });
  const graph = productGraphSchema.parse(source.graph) as ProductGraph;
  return { product, draft: draft ?? source, graph };
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const startedAt = performance.now();
  const authStartedAt = performance.now();
  const { session } = await authenticate.admin(request);
  const authMs = performance.now() - authStartedAt;
  const id = params.id;
  if (!id) throw new Response("Missing product ID", { status: 400 });
  const workspaceStartedAt = performance.now();
  const workspaceCached = await loadAdminRouteData(
    session.shop,
    `workspace:${id}`,
    () => loadWorkspace(id, session.shop),
    12_000,
  );
  const { product, draft, graph } = workspaceCached.value;
  const workspaceMs = performance.now() - workspaceStartedAt;
  const url = new URL(request.url);
  const requested = url.searchParams.get("section") as Section | null;
  const section: Section = SECTIONS.some(([key]) => key === requested)
    ? requested!
    : "overview";
  const extrasStartedAt = performance.now();
  const [materials, versions] = await Promise.all([
    section === "materials"
      ? loadAdminRouteData(
          session.shop,
          "workspace-materials",
          () =>
            prisma.materialPreset.findMany({
              where: { shop: session.shop },
              orderBy: [{ category: "asc" }, { name: "asc" }],
              take: 200,
            }),
          20_000,
        ).then((result) => result.value)
      : Promise.resolve([]),
    section === "settings"
      ? loadAdminRouteData(
          session.shop,
          `workspace-versions:${id}`,
          () =>
            prisma.configurationVersion.findMany({
              where: { configuratorProductId: id },
              orderBy: { versionNumber: "desc" },
              take: 30,
              select: {
                id: true,
                versionNumber: true,
                stage: true,
                publishedAt: true,
                changeSummary: true,
              },
            }),
          10_000,
        ).then((result) => result.value)
      : Promise.resolve([]),
  ]);
  const extrasMs = performance.now() - extrasStartedAt;
  const qa = runQa(graph);
  const totalMs = performance.now() - startedAt;
  return data(
    {
      section,
      product: {
        id: product.id,
        title: product.title,
        shopifyProductId: product.shopifyProductId,
        shopifyHandle: product.shopifyHandle,
        activeVersionId: product.activeVersionId,
      },
      draft: {
        id: draft.id,
        versionNumber: draft.versionNumber,
        stage: draft.stage,
        updatedAt: draft.updatedAt.toISOString(),
      },
      versions: versions.map((version) => ({
        id: version.id,
        versionNumber: version.versionNumber,
        stage: version.stage,
        publishedAt: version.publishedAt?.toISOString() ?? null,
        changeSummary: version.changeSummary,
      })),
      graph,
      qa,
      materials: materials.map((item) => ({
        id: item.id,
        name: item.name,
        category: item.category,
        kind: item.kind,
        swatch: item.swatch,
        definition: item.definition,
      })),
    },
    {
      headers: {
        "Server-Timing": `auth;dur=${authMs.toFixed(1)}, workspace;dur=${workspaceMs.toFixed(1)};desc="${workspaceCached.status}", extras;dur=${extrasMs.toFixed(1)}, loader;dur=${totalMs.toFixed(1)}`,
      },
    },
  );
};

async function writeShopifyProductionMetafields(
  admin: any,
  productId: string,
  graph: ProductGraph,
  versionNumber: number,
) {
  const commerceSnapshot = compileCommerceSnapshot(graph);
  const legacy = graphToLegacyConfig(graph);
  const response = await admin.graphql(
    `#graphql
      mutation Configure3DPublishGraph($metafields: [MetafieldsSetInput!]!) {
        metafieldsSet(metafields: $metafields) {
          metafields { id namespace key type }
          userErrors { field message code }
        }
      }
    `,
    {
      variables: {
        metafields: [
          {
            ownerId: productId,
            namespace: "configure3d",
            key: "product_graph",
            type: "json",
            value: JSON.stringify(graph),
          },
          {
            ownerId: productId,
            namespace: "configure3d",
            key: "commerce_snapshot",
            type: "json",
            value: JSON.stringify(commerceSnapshot),
          },
          {
            ownerId: productId,
            namespace: "configure3d",
            key: "config",
            type: "json",
            value: JSON.stringify(legacy),
          },
          {
            ownerId: productId,
            namespace: "configure3d",
            key: "config_version",
            type: "single_line_text_field",
            value: String(versionNumber),
          },
        ],
      },
    },
  );
  const payload = (await response.json()) as any;
  const errors = payload.data?.metafieldsSet?.userErrors ?? [];
  if (errors.length)
    throw new Error(errors.map((entry: any) => entry.message).join(" · "));
}

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { admin, session, billing } = await authenticate.admin(request);
  const id = params.id;
  if (!id)
    return Response.json(
      { ok: false, error: "Missing product ID" },
      { status: 400 },
    );
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const workspace = await loadWorkspace(id, session.shop);
  let graph: ProductGraph = structuredClone(workspace.graph);

  try {
    if (intent === "save-graph") {
      graph = productGraphSchema.parse(
        JSON.parse(String(form.get("graph") ?? "{}")),
      ) as ProductGraph;
    } else if (intent === "update-overview") {
      graph.product.name =
        String(form.get("name") ?? graph.product.name).trim() ||
        graph.product.name;
      graph.product.unitSystem =
        form.get("unitSystem") === "imperial" ? "imperial" : "metric";
    } else if (intent === "update-experience") {
      const camera = String(form.get("defaultCamera") ?? "iso");
      graph.experience.defaultCamera = (
        ["iso", "front", "side", "top"].includes(camera) ? camera : "iso"
      ) as ProductGraph["experience"]["defaultCamera"];
      graph.experience.explode = form.get("explode") === "on";
      graph.experience.dimensions = form.get("dimensions") === "on";
      graph.experience.hotspots = form.get("hotspots") === "on";
    } else if (intent === "update-base-price") {
      const amount = Number(form.get("basePrice"));
      if (!Number.isFinite(amount) || amount < 0)
        throw new Error("Base price must be zero or greater.");
      graph.pricing.base = { type: "literal", value: amount };
    } else if (intent === "apply-setup-suggestion") {
      const suggestionKind = String(form.get("suggestionKind") ?? "");
      if (suggestionKind === "create_parts_from_model") {
        const candidates = getModelPartCandidates(graph);
        if (!candidates.length)
          throw new Error("No unmapped model parts remain.");
        if (candidates.length > 80) {
          throw new Error(
            "Review the model structure before creating more than 80 Parts in bulk.",
          );
        }
        const stamp = Date.now().toString(36);
        graph.components.push(
          ...candidates.map((candidate, index) => ({
            id: `component-${
              candidate.meshRef
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "") || "part"
            }-${stamp}-${index + 1}`,
            name: candidate.name,
            kind: "mesh_group" as const,
            meshRefs: [candidate.meshRef],
            configurable: true,
            children: [],
            metadata: {
              defaultVisible: candidate.visible,
              source: "model-analysis",
            },
          })),
        );
      } else if (suggestionKind === "create_finish_slots_from_model") {
        const candidates = getMaterialSlotCandidates(graph);
        if (!candidates.length)
          throw new Error("No unmapped model materials remain.");
        if (candidates.length > 40) {
          throw new Error(
            "Review the material structure before creating more than 40 Finish slots in bulk.",
          );
        }
        const stamp = Date.now().toString(36);
        const presets = await Promise.all(
          candidates.map((candidate) =>
            prisma.materialPreset.upsert({
              where: {
                shop_name_category: {
                  shop: session.shop,
                  name: candidate.name,
                  category: "Imported model",
                },
              },
              create: {
                shop: session.shop,
                name: candidate.name,
                category: "Imported model",
                kind: "PBR",
                swatch: candidate.color ?? "#808080",
                definition: {
                  baseColor: candidate.color ?? "#808080",
                  roughness: candidate.roughness ?? 0.45,
                  metalness: candidate.metalness ?? 0,
                  sourceMaterialName: candidate.sourceMaterialName,
                },
              },
              update: {
                swatch: candidate.color ?? "#808080",
                definition: {
                  baseColor: candidate.color ?? "#808080",
                  roughness: candidate.roughness ?? 0.45,
                  metalness: candidate.metalness ?? 0,
                  sourceMaterialName: candidate.sourceMaterialName,
                },
              },
              select: { id: true },
            }),
          ),
        );
        graph.materialSlots.push(
          ...candidates.map((candidate, index) => ({
            id: `material-slot-${
              candidate.sourceMaterialName
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "") || "finish"
            }-${stamp}-${index + 1}`,
            name: candidate.name,
            meshRefs: candidate.meshRefs,
            allowedMaterialIds: [presets[index].id],
            defaultMaterialId: presets[index].id,
          })),
        );
      } else {
        throw new Error(
          "This Copilot suggestion requires merchant review instead of automatic application.",
        );
      }
    } else if (intent === "add-friendly-option") {
      const label = String(form.get("label") ?? "").trim();
      const friendlyType = String(form.get("friendlyType") ?? "choice");
      const choicesRaw = String(form.get("choices") ?? "").trim();
      const required = form.get("required") === "on";
      if (!label) throw new Error("Tell us what the customer is choosing.");
      const baseSlug =
        label
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "choice";
      let slug = baseSlug;
      let suffix = 2;
      while (
        graph.attributes.some((item) => item.path === `attributes.${slug}`)
      ) {
        slug = `${baseSlug}-${suffix}`;
        suffix += 1;
      }
      const typeMap: Record<
        string,
        ProductGraph["attributes"][number]["type"]
      > = {
        choice: "buttons",
        color: "color",
        material: "material",
        size: "buttons",
        text: "text",
        yesno: "checkbox",
      };
      const optionType = typeMap[friendlyType];
      if (!optionType) {
        throw new Error("Choose one of the supported easy option types.");
      }
      const choiceLabels = choicesRaw
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
        .slice(0, 50);
      const needsChoices = ["choice", "color", "material", "size"].includes(
        friendlyType,
      );
      if (needsChoices && choiceLabels.length < 2) {
        throw new Error("Add at least two choices, separated by commas.");
      }
      const usedChoiceValues = new Set<string>();
      const choices = needsChoices
        ? choiceLabels.map((choiceLabel, index) => {
            const baseValue =
              choiceLabel
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "") || `choice-${index + 1}`;
            let value = baseValue;
            let valueSuffix = 2;
            while (usedChoiceValues.has(value)) {
              value = `${baseValue}-${valueSuffix}`;
              valueSuffix += 1;
            }
            usedChoiceValues.add(value);
            return {
              id: `${slug}-${value}-${index + 1}`,
              label: choiceLabel,
              value,
            };
          })
        : undefined;
      graph.attributes.push({
        id: `${slug}-${Date.now().toString(36)}`,
        label,
        type: optionType,
        path: `attributes.${slug}`,
        required,
        ...(choices?.length
          ? { choices, defaultValue: choices[0].value }
          : friendlyType === "yesno"
            ? { defaultValue: false }
            : {}),
      });
    } else if (intent === "add-option") {
      const label = String(form.get("label") ?? "").trim();
      const type = String(form.get("optionType") ?? "buttons") as any;
      if (!label) throw new Error("Option label is required.");
      const slug =
        label
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "option";
      graph.attributes.push({
        id: `${slug}-${Date.now().toString(36)}`,
        label,
        type,
        path: `attributes.${slug}`,
        required: false,
      });
    } else if (intent === "delete-option") {
      const optionId = String(form.get("optionId") ?? "");
      graph.attributes = graph.attributes.filter(
        (item) => item.id !== optionId,
      );
    } else if (intent === "add-friendly-rule") {
      const attributeId = String(form.get("attributeId") ?? "");
      const attribute = graph.attributes.find(
        (item) => item.id === attributeId,
      );
      if (!attribute) throw new Error("Choose a customer choice first.");
      const valueRaw = String(form.get("choiceValue") ?? "").trim();
      if (!valueRaw)
        throw new Error("Tell us which customer choice triggers the rule.");
      const effect = String(form.get("friendlyEffect") ?? "show-part");
      const componentId = String(form.get("componentId") ?? "").trim();
      const amount = Number(form.get("amount") ?? 0);
      const component = flattenComponents(graph.components).find(
        (item) => item.id === componentId,
      );
      let actions: ProductRule["actions"];
      let consequenceLabel: string;
      if (effect === "add-price" || effect === "discount-price") {
        if (!Number.isFinite(amount) || amount <= 0) {
          throw new Error("Enter a price amount greater than 0.");
        }
        const signedAmount = effect === "discount-price" ? -amount : amount;
        actions = [{ type: "price_adjustment", amount: signedAmount }];
        consequenceLabel = `${signedAmount >= 0 ? "add" : "discount"} ${Math.abs(signedAmount)} ${graph.pricing.currency}`;
      } else {
        if (!component)
          throw new Error("Choose the product part affected by this rule.");
        const actionType =
          effect === "hide-part"
            ? "hide"
            : effect === "require-part"
              ? "require"
              : "show";
        actions =
          actionType === "require"
            ? [
                { type: "require", target: component.id },
                { type: "show", target: component.id },
              ]
            : [{ type: actionType, target: component.id }];
        consequenceLabel = `${actionType} ${component.name}`;
      }
      const choice = attribute.choices?.find(
        (item) => String(item.value) === valueRaw || item.label === valueRaw,
      );
      let conditionValue: unknown;
      let conditionLabel = valueRaw;
      if (attribute.choices?.length) {
        if (!choice) {
          throw new Error(
            `Choose a valid ${attribute.label} value: ${attribute.choices
              .slice(0, 8)
              .map((item) => item.label)
              .join(", ")}.`,
          );
        }
        conditionValue = choice.value;
        conditionLabel = choice.label;
      } else if (attribute.type === "checkbox") {
        if (valueRaw !== "true" && valueRaw !== "false") {
          throw new Error(`Choose true or false for ${attribute.label}.`);
        }
        conditionValue = valueRaw === "true";
        conditionLabel = valueRaw === "true" ? "Yes" : "No";
      } else {
        throw new Error(
          `${attribute.label} does not have preset values. Use the Advanced rule editor for this condition.`,
        );
      }
      graph.rules.push({
        id: `rule-${Date.now().toString(36)}`,
        name:
          String(form.get("name") ?? "").trim() ||
          `When ${attribute.label} is ${conditionLabel}, ${consequenceLabel}`,
        enabled: true,
        priority: graph.rules.length * 10,
        when: {
          kind: "group",
          operator: "AND",
          conditions: [
            {
              kind: "condition",
              field: attribute.path,
              operator: "eq",
              value: conditionValue,
            },
          ],
        },
        actions,
      });
    } else if (intent === "add-rule") {
      const field = String(form.get("field") ?? "").trim();
      const operator = String(form.get("operator") ?? "eq") as RuleOperator;
      const valueRaw = String(form.get("value") ?? "");
      const name = String(form.get("name") ?? "New rule").trim() || "New rule";
      if (!field) throw new Error("Rule field is required.");
      graph.rules.push({
        id: `rule-${Date.now().toString(36)}`,
        name,
        enabled: true,
        priority: graph.rules.length * 10,
        when: {
          kind: "group",
          operator: "AND",
          conditions: [
            {
              kind: "condition",
              field,
              operator,
              value: parseRuleValue(valueRaw),
            },
          ],
        },
        actions: [ruleActionFromForm(form)],
      });
    } else if (intent === "toggle-rule") {
      const rule = graph.rules.find(
        (item) => item.id === String(form.get("ruleId") ?? ""),
      );
      if (!rule) throw new Error("Rule not found.");
      rule.enabled = !rule.enabled;
    } else if (intent === "set-rule-operator") {
      const rule = graph.rules.find(
        (item) => item.id === String(form.get("ruleId") ?? ""),
      );
      if (!rule) throw new Error("Rule not found.");
      rule.when.operator = form.get("groupOperator") === "OR" ? "OR" : "AND";
    } else if (intent === "add-rule-condition") {
      const rule = graph.rules.find(
        (item) => item.id === String(form.get("ruleId") ?? ""),
      );
      if (!rule) throw new Error("Rule not found.");
      const field = String(form.get("field") ?? "").trim();
      if (!field) throw new Error("Condition field is required.");
      rule.when.conditions.push({
        kind: "condition",
        field,
        operator: String(form.get("operator") ?? "eq") as RuleOperator,
        value: parseRuleValue(String(form.get("value") ?? "")),
      });
    } else if (intent === "remove-rule-condition") {
      const rule = graph.rules.find(
        (item) => item.id === String(form.get("ruleId") ?? ""),
      );
      if (!rule) throw new Error("Rule not found.");
      const index = Number(form.get("conditionIndex"));
      if (
        Number.isInteger(index) &&
        index >= 0 &&
        index < rule.when.conditions.length
      ) {
        rule.when.conditions.splice(index, 1);
      }
    } else if (intent === "add-rule-action") {
      const rule = graph.rules.find(
        (item) => item.id === String(form.get("ruleId") ?? ""),
      );
      if (!rule) throw new Error("Rule not found.");
      rule.actions.push(ruleActionFromForm(form));
    } else if (intent === "remove-rule-action") {
      const rule = graph.rules.find(
        (item) => item.id === String(form.get("ruleId") ?? ""),
      );
      if (!rule) throw new Error("Rule not found.");
      const index = Number(form.get("actionIndex"));
      if (
        Number.isInteger(index) &&
        index >= 0 &&
        index < rule.actions.length
      ) {
        rule.actions.splice(index, 1);
      }
    } else if (intent === "delete-rule") {
      const ruleId = String(form.get("ruleId") ?? "");
      graph.rules = graph.rules.filter((rule) => rule.id !== ruleId);
    } else if (intent === "create-material") {
      const name = String(form.get("name") ?? "").trim();
      const category =
        String(form.get("category") ?? "Custom").trim() || "Custom";
      const swatch = String(form.get("swatch") ?? "#808080");
      if (!name) throw new Error("Material name is required.");
      await prisma.materialPreset.upsert({
        where: { shop_name_category: { shop: session.shop, name, category } },
        create: {
          shop: session.shop,
          name,
          category,
          kind: "PBR",
          swatch,
          definition: { baseColor: swatch, roughness: 0.45, metalness: 0 },
        },
        update: {
          swatch,
          definition: { baseColor: swatch, roughness: 0.45, metalness: 0 },
        },
      });
      invalidateAdminRouteData(session.shop);
      return Response.json({ ok: true, message: "Material saved." });
    } else if (intent === "publish") {
      const access = await getBillingState({ billing, shop: session.shop });
      if (!access.active) {
        return Response.json(
          {
            ok: false,
            error: "Choose and approve a Configure3D plan before publishing.",
          },
          { status: 402 },
        );
      }
      const qa = runQa(graph);
      if (!qa.valid)
        return Response.json(
          { ok: false, error: "Fix QA errors before publishing.", qa },
          { status: 422 },
        );
      await writeShopifyProductionMetafields(
        admin,
        workspace.product.shopifyProductId,
        graph,
        workspace.draft.versionNumber,
      );
      const result = await publishDraft({
        productId: id,
        shop: session.shop,
        actor: actor(session),
      });
      invalidateAdminRouteData(session.shop);
      return Response.json({
        ok: result.ok,
        message: result.ok
          ? `Published v${result.production?.versionNumber}.`
          : "Publish blocked by QA.",
        qa: result.qa,
      });
    } else if (intent === "rollback") {
      const versionId = String(form.get("versionId") ?? "");
      await rollbackToVersion({
        productId: id,
        versionId,
        shop: session.shop,
        actor: actor(session),
      });
      invalidateAdminRouteData(session.shop);
      return Response.json({
        ok: true,
        message: "A new draft was restored from that version.",
      });
    } else if (intent === "run-qa") {
      return Response.json({
        ok: true,
        message: "QA complete.",
        qa: runQa(graph),
      });
    } else {
      return Response.json(
        { ok: false, error: "Unknown workspace action." },
        { status: 400 },
      );
    }

    const saved = await saveDraftGraph({
      productId: id,
      shop: session.shop,
      graph,
      actor: actor(session),
      summary: intent.replaceAll("-", " "),
    });
    invalidateAdminRouteData(session.shop);
    return Response.json({ ok: true, message: "Draft saved.", qa: saved.qa });
  } catch (caught) {
    const error =
      caught instanceof Error ? caught.message : "Workspace action failed.";
    return Response.json({ ok: false, error }, { status: 400 });
  }
};

function nav(productId: string, active: Section) {
  const labels = new Map(SECTIONS);
  return (
    <nav className="c3d-admin-nav" aria-label="Product workspace">
      {SECTION_GROUPS.map((group) => (
        <div className="c3d-admin-nav-group" key={group.label}>
          <div className="c3d-admin-nav-label">{group.label}</div>
          {group.items.map((key) => (
            <Link
              key={key}
              to={`/app/products/${productId}?section=${key}`}
              prefetch="intent"
              className={`c3d-admin-nav-item${active === key ? " is-active" : ""}`}
              aria-current={active === key ? "page" : undefined}
            >
              <span>{labels.get(key as Section)}</span>
              {active === key && <span className="c3d-admin-nav-marker" />}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

function countComponents(nodes: ProductGraph["components"]): number {
  return nodes.reduce(
    (sum, node) => sum + 1 + countComponents(node.children),
    0,
  );
}

function flattenComponents(
  nodes: ProductGraph["components"],
  depth = 0,
): Array<ProductGraph["components"][number] & { depth: number }> {
  return nodes.flatMap((node) => [
    { ...node, depth },
    ...flattenComponents(node.children, depth + 1),
  ]);
}

function decisionValue(value: unknown) {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function parseRuleValue(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  if (raw !== "" && Number.isFinite(Number(raw))) return Number(raw);
  return raw;
}

function ruleActionFromForm(form: FormData): ProductRule["actions"][number] {
  const actionType = String(form.get("actionType") ?? "show");
  const target = String(form.get("target") ?? "").trim();
  const actionValue = String(form.get("actionValue") ?? "").trim();
  if (actionType === "price_adjustment") {
    const amount = Number(form.get("amount") ?? 0);
    if (!Number.isFinite(amount))
      throw new Error("Price adjustment must be numeric.");
    return { type: "price_adjustment", amount };
  }
  if (actionType === "remove_price")
    return { type: "remove_price", target: target || undefined };
  if (!target) throw new Error("Rule action target is required.");
  if (actionType === "set_value") {
    return {
      type: "set_value",
      target,
      value: parseRuleValue(actionValue) as never,
    };
  }
  if (actionType === "set_material") {
    if (!actionValue) throw new Error("Material ID is required.");
    return { type: "set_material", target, materialId: actionValue };
  }
  if (actionType === "set_component") {
    if (!actionValue) throw new Error("Component ID is required.");
    return { type: "set_component", target, componentId: actionValue };
  }
  if (["show", "hide", "enable", "disable", "require"].includes(actionType)) {
    return {
      type: actionType as "show" | "hide" | "enable" | "disable" | "require",
      target,
    };
  }
  throw new Error("Unsupported rule action.");
}

function actionSummary(action: ProductRule["actions"][number]) {
  if (action.type === "price_adjustment")
    return `Adjust price ${action.amount >= 0 ? "+" : ""}${action.amount}`;
  if (action.type === "set_value")
    return `Set ${action.target} = ${String(action.value)}`;
  if (action.type === "set_material")
    return `Set material ${action.target} → ${action.materialId}`;
  if (action.type === "set_component")
    return `Set component ${action.target} → ${action.componentId}`;
  if (action.type === "remove_price")
    return `Remove price ${action.target ?? "adjustment"}`;
  return `${action.type.replaceAll("_", " ")} ${action.target}`;
}

function conditionSummary(entry: ProductRule["when"]["conditions"][number]) {
  if (entry.kind === "group") {
    return `${entry.operator} group · ${entry.conditions.length} nested condition${entry.conditions.length === 1 ? "" : "s"}`;
  }
  const expected =
    entry.value === undefined ? "" : ` ${decisionValue(entry.value)}`;
  return `${entry.field} ${entry.operator}${expected}`;
}

function friendlyOptionType(type: ProductGraph["attributes"][number]["type"]) {
  const labels: Partial<
    Record<ProductGraph["attributes"][number]["type"], string>
  > = {
    color: "Color choice",
    material: "Finish / material",
    component: "Part choice",
    dropdown: "Choice list",
    buttons: "Choice buttons",
    image_swatches: "Visual choice",
    text: "Customer text",
    number: "Number",
    dimensions: "Measurements",
    checkbox: "Yes / no",
    multi_select: "Multiple choices",
    file_upload: "Customer upload",
  };
  return labels[type] ?? type;
}

function friendlyConditionSummary(
  entry: ProductRule["when"]["conditions"][number],
  graph: ProductGraph,
) {
  if (entry.kind === "group") {
    return `${entry.operator === "AND" ? "All" : "Any"} of ${entry.conditions.length} conditions`;
  }
  const attribute = graph.attributes.find((item) => item.path === entry.field);
  const fieldLabel =
    attribute?.label ?? entry.field.replace(/^attributes\./, "");
  const choice = attribute?.choices?.find(
    (item) => String(item.value) === String(entry.value),
  );
  const valueLabel = choice?.label ?? decisionValue(entry.value);
  const operatorLabel: Record<string, string> = {
    eq: "is",
    neq: "is not",
    gt: "is greater than",
    gte: "is at least",
    lt: "is less than",
    lte: "is at most",
    contains: "contains",
    truthy: "is on",
    falsy: "is off",
  };
  return `${fieldLabel} ${operatorLabel[entry.operator] ?? entry.operator}${entry.value === undefined ? "" : ` ${valueLabel}`}`;
}

function friendlyActionSummary(
  action: ProductRule["actions"][number],
  graph: ProductGraph,
) {
  const parts = flattenComponents(graph.components);
  if (action.type === "price_adjustment") {
    const verb = action.amount >= 0 ? "add" : "discount";
    return `${verb} ${Math.abs(action.amount)} ${graph.pricing.currency}`;
  }
  if (action.type === "remove_price") return "remove a price adjustment";
  const part =
    "target" in action
      ? parts.find((item) => item.id === action.target)
      : undefined;
  const targetLabel =
    part?.name ?? ("target" in action ? action.target : "selection");
  if (action.type === "show") return `show ${targetLabel}`;
  if (action.type === "hide") return `hide ${targetLabel}`;
  if (action.type === "require") return `require ${targetLabel}`;
  if (action.type === "enable") return `enable ${targetLabel}`;
  if (action.type === "disable") return `disable ${targetLabel}`;
  if (action.type === "set_value")
    return `set ${targetLabel} to ${decisionValue(action.value)}`;
  if (action.type === "set_material") return `change ${targetLabel} material`;
  if (action.type === "set_component") return `change ${targetLabel} part`;
  return "update selection";
}

function friendlyRuleSentence(rule: ProductRule, graph: ProductGraph) {
  const conditions = rule.when.conditions.map((entry) =>
    friendlyConditionSummary(entry, graph),
  );
  const actions = rule.actions.map((action) =>
    friendlyActionSummary(action, graph),
  );
  const joiner = rule.when.operator === "AND" ? " and " : " or ";
  return `When ${conditions.join(joiner) || "the condition matches"} → ${actions.join(", ") || "no change"}.`;
}

function flattenDecisionEvidence(
  group: DecisionGroupTrace,
  depth = 0,
): Array<{
  depth: number;
  field: string;
  operator: string;
  expected: unknown;
  actual: unknown;
  passed: boolean;
}> {
  return group.conditions.flatMap((condition) =>
    condition.kind === "group"
      ? flattenDecisionEvidence(condition, depth + 1)
      : [
          {
            depth,
            field: condition.field,
            operator: condition.operator,
            expected: condition.expected,
            actual: condition.actual,
            passed: condition.passed,
          },
        ],
  );
}

export default function ProductWorkspace() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>() as any;
  useEffect(() => {
    if (actionData?.ok) invalidateClientRouteCache();
  }, [actionData]);
  const graph = data.graph as ProductGraph;
  const decisionLens = useMemo(
    () => (data.section === "intelligence" ? buildDecisionLens(graph) : null),
    [data.section, graph],
  );
  const ruleDiagnostics = useMemo(
    () => analyzeRuleSet(graph.rules),
    [graph.rules],
  );
  const rulePreview = useMemo(
    () => (data.section === "rules" ? buildDecisionLens(graph).ruleTrace : []),
    [data.section, graph],
  );
  const setupSuggestions = useMemo(() => buildSetupSuggestions(graph), [graph]);
  const setupPartCandidates = useMemo(
    () => getModelPartCandidates(graph),
    [graph],
  );
  const setupMaterialCandidates = useMemo(
    () => getMaterialSlotCandidates(graph),
    [graph],
  );
  const components = flattenComponents(graph.components);
  const friendlyRuleAttributes = graph.attributes.filter(
    (attribute) =>
      attribute.type === "checkbox" ||
      Boolean(
        attribute.choices?.length &&
        attribute.choices.every((choice) =>
          ["string", "number", "boolean"].includes(typeof choice.value),
        ),
      ),
  );
  const basePrice =
    graph.pricing.base.type === "literal" ? graph.pricing.base.value : 0;
  const sectionMeta = SECTION_DETAILS[data.section];
  const readiness = [
    {
      label: "3D model",
      ready: Boolean(graph.model.sourceUrl),
      href: `/app/products/${data.product.id}?section=3d`,
    },
    {
      label: "Components",
      ready: components.length > 0,
      href: `/app/products/${data.product.id}?section=components`,
    },
    {
      label: "Options",
      ready: graph.attributes.length > 0,
      href: `/app/products/${data.product.id}?section=options`,
    },
    {
      label: "Pricing",
      ready: basePrice > 0 || graph.pricing.rules.length > 0,
      href: `/app/products/${data.product.id}?section=pricing`,
    },
    {
      label: "QA",
      ready: data.qa.valid,
      href: `/app/products/${data.product.id}?section=health`,
    },
  ];
  const readinessComplete = readiness.filter((item) => item.ready).length;
  const readinessPercent = Math.round(
    (readinessComplete / readiness.length) * 100,
  );
  const setupSteps = [
    {
      n: 1,
      title: "Attach and analyze the 3D model",
      detail:
        "Upload a GLB, inspect model health, and keep the source model preserved.",
      ready: Boolean(graph.model.sourceUrl),
      href: `/app/products/${data.product.id}?section=3d`,
    },
    {
      n: 2,
      title: "Map configurable parts",
      detail:
        "Turn model meshes into explicit product components and variants.",
      ready: components.length > 0,
      href: `/app/products/${data.product.id}?section=components`,
    },
    {
      n: 3,
      title: "Define material slots",
      detail:
        "Map reusable finishes to the exact meshes they are allowed to affect.",
      ready: graph.materialSlots.length > 0,
      href: `/app/products/${data.product.id}?section=materials`,
    },
    {
      n: 4,
      title: "Create customer options",
      detail:
        "Expose meaningful controls, defaults, choices, and production keys.",
      ready: graph.attributes.length > 0,
      href: `/app/products/${data.product.id}?section=options`,
    },
    {
      n: 5,
      title: "Validate rules and pricing",
      detail:
        "Use visual rules, Decision Lens, and authoritative pricing before launch.",
      ready:
        ruleDiagnostics.errors === 0 &&
        (basePrice > 0 || graph.pricing.rules.length > 0),
      href: `/app/products/${data.product.id}?section=rules`,
    },
    {
      n: 6,
      title: "Pass configuration QA",
      detail:
        "Clear publish blockers and review warnings across model, commerce, and production.",
      ready: data.qa.valid,
      href: `/app/products/${data.product.id}?section=health`,
    },
    {
      n: 7,
      title: "Publish and verify storefront",
      detail:
        "Publish the validated graph, preview the live runtime, and test cart pricing.",
      ready: Boolean(data.product.activeVersionId),
      href: `/app/products/${data.product.id}?section=overview`,
    },
  ];
  const setupComplete = setupSteps.filter((step) => step.ready).length;
  const setupPercent = Math.round((setupComplete / setupSteps.length) * 100);

  return (
    <s-page heading={data.product.title}>
      <s-badge slot="accessory" tone="info">
        Draft v{data.draft.versionNumber}
      </s-badge>
      <s-button
        slot="primary-action"
        commandFor="publish-confirm"
        variant="primary"
      >
        Publish
      </s-button>
      <s-button
        slot="secondary-actions"
        href="/demo"
        target="auto"
        variant="tertiary"
      >
        Preview runtime
      </s-button>

      <s-modal id="publish-confirm" heading="Publish configurator">
        <s-paragraph>
          Publish the current validated graph to Shopify and create a fresh
          draft for future changes?
        </s-paragraph>
        <Form method="post">
          <input type="hidden" name="intent" value="publish" />
          <s-button slot="primary-action" type="submit" variant="primary">
            Publish to production
          </s-button>
        </Form>
        <s-button
          slot="secondary-actions"
          commandFor="publish-confirm"
          command="--hide"
        >
          Cancel
        </s-button>
      </s-modal>

      {actionData && (
        <s-section>
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>{actionData.message ?? actionData.error}</s-paragraph>
          </s-banner>
        </s-section>
      )}

      <div className="c3d-admin-shell">
        <aside className="c3d-admin-sidebar">
          <div className="c3d-admin-sidebar-head">
            <div className="c3d-admin-eyebrow">Product configurator</div>
            <div className="c3d-admin-product-name">{data.product.title}</div>
            <div className="c3d-admin-product-meta">
              Draft v{data.draft.versionNumber}
              <span>·</span>
              {data.product.activeVersionId ? "Live" : "Unpublished"}
            </div>
          </div>
          {nav(data.product.id, data.section)}
          <div className="c3d-admin-sidebar-foot">
            <div className="c3d-admin-health-row">
              <span
                className={`c3d-admin-status-dot ${data.qa.valid ? "is-good" : "is-warning"}`}
              />
              <span>Health {data.qa.score}/100</span>
            </div>
            <div className="c3d-admin-saved">
              Saved {new Date(data.draft.updatedAt).toLocaleString()}
            </div>
          </div>
        </aside>

        <main className="c3d-admin-main">
          <div className="c3d-admin-pagehead">
            <div>
              <div className="c3d-admin-eyebrow">Product workspace</div>
              <h2>{sectionMeta.title}</h2>
              <p>{sectionMeta.description}</p>
            </div>
            <div className="c3d-admin-pagehead-status">
              <span
                className={`c3d-admin-pill ${data.qa.valid ? "is-success" : "is-warning"}`}
              >
                {data.qa.valid ? "Publishable" : "Needs attention"}
              </span>
              <span className="c3d-admin-pill">
                {countComponents(graph.components)} components
              </span>
              <span className="c3d-admin-pill">
                {graph.attributes.length} options
              </span>
              <span className="c3d-admin-pill">{graph.rules.length} rules</span>
            </div>
          </div>

          {data.section === "overview" && (
            <div className="c3d-dashboard-stack">
              <div className="c3d-kpi-grid">
                <div className="c3d-kpi-card">
                  <div className="c3d-kpi-label">Lifecycle</div>
                  <div className="c3d-kpi-value">
                    Draft v{data.draft.versionNumber}
                  </div>
                  <div className="c3d-kpi-meta">
                    <span
                      className={`c3d-admin-status-dot ${data.product.activeVersionId ? "is-good" : "is-neutral"}`}
                    />
                    {data.product.activeVersionId
                      ? "Production is live"
                      : "Not published yet"}
                  </div>
                </div>
                <div className="c3d-kpi-card">
                  <div className="c3d-kpi-label">3D model</div>
                  <div className="c3d-kpi-value">
                    {graph.model.report?.meshes ?? graph.components.length}{" "}
                    parts
                  </div>
                  <div className="c3d-kpi-meta">
                    {graph.model.originalFilename ?? "No model attached"}
                  </div>
                </div>
                <div className="c3d-kpi-card">
                  <div className="c3d-kpi-label">Base price</div>
                  <div className="c3d-kpi-value">
                    {new Intl.NumberFormat(undefined, {
                      style: "currency",
                      currency: graph.pricing.currency,
                    }).format(basePrice)}
                  </div>
                  <div className="c3d-kpi-meta">
                    {graph.pricing.rules.length} dynamic pricing rules
                  </div>
                </div>
                <div className="c3d-kpi-card">
                  <div className="c3d-kpi-label">Configuration health</div>
                  <div className="c3d-kpi-value">{data.qa.score}/100</div>
                  <div className="c3d-kpi-meta">
                    <span
                      className={`c3d-admin-status-dot ${data.qa.valid ? "is-good" : "is-warning"}`}
                    />
                    {data.qa.issues.length
                      ? `${data.qa.issues.length} findings`
                      : "No blockers detected"}
                  </div>
                </div>
              </div>

              <div className="c3d-overview-grid">
                <s-section heading="Setup readiness">
                  <div className="c3d-readiness">
                    <div className="c3d-readiness-head">
                      <div>
                        <div className="c3d-readiness-score">
                          {readinessPercent}%
                        </div>
                        <div className="c3d-readiness-caption">
                          {readinessComplete} of {readiness.length} essentials
                          ready
                        </div>
                      </div>
                      <a
                        className="c3d-text-link"
                        href={`/app/products/${data.product.id}?section=health`}
                      >
                        Open health →
                      </a>
                    </div>
                    <div
                      className="c3d-progress-track"
                      aria-label={`${readinessPercent}% setup complete`}
                    >
                      <div
                        className="c3d-progress-value"
                        style={{ width: `${readinessPercent}%` }}
                      />
                    </div>
                    <div className="c3d-readiness-list">
                      {readiness.map((item) => (
                        <a
                          key={item.label}
                          href={item.href}
                          className="c3d-readiness-item"
                        >
                          <span
                            className={`c3d-admin-status-dot ${item.ready ? "is-good" : "is-neutral"}`}
                          />
                          <span>{item.label}</span>
                          <span className="c3d-readiness-state">
                            {item.ready ? "Ready" : "Set up"}
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                </s-section>

                <s-section heading="Quick actions">
                  <div className="c3d-quick-actions">
                    <a
                      className="c3d-quick-action"
                      href={`/app?productId=${encodeURIComponent(data.product.shopifyProductId)}`}
                    >
                      <strong>Open 3D Studio</strong>
                      <span>
                        Upload, inspect, and analyze the product model.
                      </span>
                    </a>
                    <a
                      className="c3d-quick-action"
                      href={`/app/products/${data.product.id}?section=options`}
                    >
                      <strong>Manage options</strong>
                      <span>Control what customers can customize.</span>
                    </a>
                    <a
                      className="c3d-quick-action"
                      href={`/app/products/${data.product.id}?section=pricing`}
                    >
                      <strong>Review pricing</strong>
                      <span>Check base price and dynamic adjustments.</span>
                    </a>
                    <a
                      className="c3d-quick-action"
                      href={`/app/products/${data.product.id}?section=intelligence`}
                    >
                      <strong>Open Decision Lens</strong>
                      <span>
                        Preview price, rule, BOM, and variant consequences
                        before shoppers click.
                      </span>
                    </a>
                    <a
                      className="c3d-quick-action"
                      href="/demo"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <strong>Preview storefront</strong>
                      <span>Open the public runtime experience.</span>
                    </a>
                  </div>
                </s-section>
              </div>

              <s-section heading="Product identity">
                <Form method="post">
                  <input type="hidden" name="intent" value="update-overview" />
                  <s-grid
                    gridTemplateColumns="minmax(0,1fr) 240px auto"
                    gap="base"
                    alignItems="end"
                  >
                    <s-text-field
                      name="name"
                      label="Workspace name"
                      value={graph.product.name}
                    />
                    <s-select
                      name="unitSystem"
                      label="Unit system"
                      value={graph.product.unitSystem}
                    >
                      <s-option value="metric">Metric</s-option>
                      <s-option value="imperial">Imperial</s-option>
                    </s-select>
                    <s-button type="submit" variant="primary">
                      Save changes
                    </s-button>
                  </s-grid>
                </Form>
              </s-section>

              {data.qa.issues.length > 0 && (
                <s-section heading="Needs attention">
                  <div className="c3d-attention-list">
                    {data.qa.issues.slice(0, 4).map((issue) => (
                      <a
                        key={issue.id}
                        href={`/app/products/${data.product.id}?section=health`}
                        className="c3d-attention-item"
                      >
                        <span
                          className={`c3d-admin-status-dot ${issue.severity === "error" ? "is-danger" : "is-warning"}`}
                        />
                        <span>
                          <strong>{issue.message}</strong>
                          {issue.fix && <small>{issue.fix}</small>}
                        </span>
                        <span>Review →</span>
                      </a>
                    ))}
                  </div>
                </s-section>
              )}
            </div>
          )}

          {data.section === "setup" && (
            <div className="c3d-setup-guide">
              <section className="c3d-setup-hero">
                <div>
                  <div className="c3d-admin-eyebrow">Guided product setup</div>
                  <h3>{setupPercent}% launch ready</h3>
                  <p>
                    Configure3D orders the work so model structure, commercial
                    logic, production output, and QA are validated before
                    publish.
                  </p>
                </div>
                <div className="c3d-setup-hero-meta">
                  <strong>
                    {setupComplete}/{setupSteps.length}
                  </strong>
                  <small>steps complete</small>
                </div>
              </section>
              <div
                className="c3d-progress-track"
                aria-label={`${setupPercent}% setup complete`}
              >
                <div
                  className="c3d-progress-value"
                  style={{ width: `${setupPercent}%` }}
                />
              </div>

              <section className="c3d-persona-goals">
                <header>
                  <div>
                    <div className="c3d-admin-eyebrow">
                      Start from the business goal
                    </div>
                    <h3>I want to…</h3>
                    <p>
                      Pick the outcome you need. You do not need to know
                      configurator terminology first.
                    </p>
                  </div>
                </header>
                <div className="c3d-persona-goal-grid">
                  {[
                    {
                      title: "Let customers choose colors, sizes or finishes",
                      detail:
                        "Create simple storefront choices with normal labels.",
                      href: `/app/products/${data.product.id}?section=options`,
                      action: "Create choices",
                    },
                    {
                      title: "Show or hide a part based on a choice",
                      detail:
                        "Example: choosing a motor shows the motor housing.",
                      href: `/app/products/${data.product.id}?section=rules`,
                      action: "Create a rule",
                    },
                    {
                      title: "Charge more for an upgrade",
                      detail:
                        "Add or discount price when a customer selects an option.",
                      href: `/app/products/${data.product.id}?section=rules`,
                      action: "Set price logic",
                    },
                    {
                      title: "Collect custom text from the customer",
                      detail:
                        "Useful for names, labels, signage and simple personalization. File/logo upload stays in the 2D personalization milestone until its production-file pipeline is ready.",
                      href: `/app/products/${data.product.id}?section=options`,
                      action: "Add custom text",
                    },
                    {
                      title: "Send a customer a quote",
                      detail:
                        "Create a shareable quote with PDF, expiry and approval status.",
                      href: "/app/quotes",
                      action: "Open quotes",
                    },
                    {
                      title: "Prepare what production needs",
                      detail:
                        "Review parts, SKUs and the generated production/BOM output.",
                      href: "/app/production",
                      action: "Open production",
                    },
                  ].map((goal) => (
                    <Link
                      key={goal.title}
                      to={goal.href}
                      prefetch="intent"
                      className="c3d-persona-goal"
                    >
                      <strong>{goal.title}</strong>
                      <small>{goal.detail}</small>
                      <span>{goal.action} →</span>
                    </Link>
                  ))}
                </div>
              </section>

              <section className="c3d-persona-glossary">
                <div>
                  <strong>Parts</strong>
                  <span>The physical pieces of the product.</span>
                </div>
                <div>
                  <strong>Customer choices</strong>
                  <span>What shoppers can change.</span>
                </div>
                <div>
                  <strong>Rules</strong>
                  <span>When this happens → do that.</span>
                </div>
                <div>
                  <strong>Production</strong>
                  <span>What needs to be built, cut, printed or ordered.</span>
                </div>
              </section>

              <section className="c3d-setup-copilot">
                <header className="c3d-setup-copilot-head">
                  <div>
                    <div className="c3d-admin-eyebrow">Setup Copilot</div>
                    <h3>
                      Recommended next actions from your actual product data
                    </h3>
                    <p>
                      Deterministic and review-only. Copilot never silently
                      changes a product and does not invent model structure.
                    </p>
                  </div>
                  <span className="c3d-admin-pill is-info">
                    Beta · evidence-based
                  </span>
                </header>
                {setupSuggestions.length ? (
                  <div className="c3d-setup-copilot-list">
                    {setupSuggestions.map((suggestion) => {
                      const previewItems =
                        suggestion.kind === "create_parts_from_model"
                          ? setupPartCandidates.map((item) => item.name)
                          : suggestion.kind === "create_finish_slots_from_model"
                            ? setupMaterialCandidates.map((item) => item.name)
                            : [];
                      return (
                        <article
                          className="c3d-setup-copilot-item"
                          key={suggestion.id}
                        >
                          <div className="c3d-setup-copilot-copy">
                            <div className="c3d-setup-copilot-title">
                              <strong>{suggestion.title}</strong>
                              <span
                                className={`c3d-admin-pill ${suggestion.confidence === "high" ? "is-success" : ""}`}
                              >
                                {suggestion.confidence} confidence
                              </span>
                            </div>
                            <small>{suggestion.detail}</small>
                            {previewItems.length > 0 && (
                              <details className="c3d-setup-copilot-preview">
                                <summary>Review what will be created</summary>
                                <div>
                                  {previewItems.slice(0, 16).map((item) => (
                                    <span key={item}>{item}</span>
                                  ))}
                                  {previewItems.length > 16 && (
                                    <span>
                                      +{previewItems.length - 16} more
                                    </span>
                                  )}
                                </div>
                              </details>
                            )}
                          </div>
                          <div className="c3d-setup-copilot-action">
                            {suggestion.actionable ? (
                              <Form method="post">
                                <input
                                  type="hidden"
                                  name="intent"
                                  value="apply-setup-suggestion"
                                />
                                <input
                                  type="hidden"
                                  name="suggestionKind"
                                  value={suggestion.kind}
                                />
                                <s-button type="submit" variant="primary">
                                  Review & apply
                                </s-button>
                              </Form>
                            ) : suggestion.hrefSection ? (
                              <Link
                                to={`/app/products/${data.product.id}?section=${suggestion.hrefSection}`}
                                prefetch="intent"
                                className="c3d-copilot-review-link"
                              >
                                Review →
                              </Link>
                            ) : null}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : (
                  <div className="c3d-setup-copilot-clear">
                    <span>✓</span>
                    <div>
                      <strong>No deterministic setup gaps detected</strong>
                      <small>
                        Continue with QA, storefront preview, and publish
                        review.
                      </small>
                    </div>
                  </div>
                )}
              </section>

              {(() => {
                const next = setupSteps.find((step) => !step.ready);
                return next ? (
                  <section className="c3d-setup-next">
                    <span>Next recommended step</span>
                    <div>
                      <strong>
                        {next.n}. {next.title}
                      </strong>
                      <small>{next.detail}</small>
                    </div>
                    <Link
                      to={next.href}
                      prefetch="intent"
                      className="c3d-setup-next-action"
                    >
                      Continue →
                    </Link>
                  </section>
                ) : (
                  <section className="c3d-setup-next is-complete">
                    <span>Launch state</span>
                    <div>
                      <strong>All guided steps are complete</strong>
                      <small>
                        The current graph is configured, validated, and has a
                        published production version.
                      </small>
                    </div>
                    <a
                      href="/demo"
                      target="_blank"
                      rel="noreferrer"
                      className="c3d-setup-next-action"
                    >
                      Open runtime ↗
                    </a>
                  </section>
                );
              })()}

              <section className="c3d-setup-steps">
                {setupSteps.map((step) => (
                  <Link
                    key={step.n}
                    to={step.href}
                    prefetch="intent"
                    className={`c3d-setup-step${step.ready ? " is-ready" : ""}`}
                  >
                    <span className="c3d-setup-step-number">
                      {step.ready ? "✓" : step.n}
                    </span>
                    <span className="c3d-setup-step-copy">
                      <strong>{step.title}</strong>
                      <small>{step.detail}</small>
                    </span>
                    <span
                      className={`c3d-admin-pill ${step.ready ? "is-success" : ""}`}
                    >
                      {step.ready ? "Ready" : "Set up"}
                    </span>
                    <span className="c3d-resource-arrow">→</span>
                  </Link>
                ))}
              </section>

              <section className="c3d-setup-gates">
                <div>
                  <span>Rule integrity</span>
                  <strong>
                    {ruleDiagnostics.errors
                      ? `${ruleDiagnostics.errors} conflict${ruleDiagnostics.errors === 1 ? "" : "s"}`
                      : "Clear"}
                  </strong>
                </div>
                <div>
                  <span>QA score</span>
                  <strong>{data.qa.score}/100</strong>
                </div>
                <div>
                  <span>Production state</span>
                  <strong>
                    {data.product.activeVersionId ? "Live" : "Draft only"}
                  </strong>
                </div>
                <div>
                  <span>Decision intelligence</span>
                  <strong>
                    {graph.attributes.some((item) => item.choices?.length)
                      ? "Available"
                      : "Needs choices"}
                  </strong>
                </div>
              </section>
            </div>
          )}

          {data.section === "builder" && (
            <s-section heading="Builder">
              <s-grid gridTemplateColumns="repeat(3,minmax(0,1fr))" gap="base">
                {[
                  ["1", "Model", "Import and inspect GLB/GLTF"],
                  ["2", "Components", "Group meshes into product structure"],
                  ["3", "Materials", "Assign reusable PBR materials"],
                  ["4", "Options", "Expose customer choices"],
                  [
                    "5",
                    "Rules + pricing",
                    "Encode compatibility and commercial logic",
                  ],
                  ["6", "QA + publish", "Validate and release safely"],
                ].map(([step, title, detail]) => (
                  <s-box
                    key={step}
                    padding="base"
                    border="base"
                    borderRadius="base"
                  >
                    <s-grid gap="small-100">
                      <s-badge>{step}</s-badge>
                      <s-text type="strong">{title}</s-text>
                      <s-text color="subdued">{detail}</s-text>
                    </s-grid>
                  </s-box>
                ))}
              </s-grid>
            </s-section>
          )}

          {data.section === "3d" && (
            <>
              <s-section heading="Model health">
                {graph.model.sourceUrl ? (
                  graph.model.report ? (
                    <s-grid gap="base">
                      <s-grid
                        gridTemplateColumns="repeat(4,minmax(0,1fr))"
                        gap="base"
                      >
                        {[
                          [
                            "Meshes",
                            graph.model.report.meshes.toLocaleString(),
                          ],
                          [
                            "Triangles",
                            graph.model.report.triangles.toLocaleString(),
                          ],
                          [
                            "Vertices",
                            graph.model.report.vertices?.toLocaleString() ??
                              "—",
                          ],
                          [
                            "Materials",
                            graph.model.report.materials.toLocaleString(),
                          ],
                          [
                            "Textures",
                            graph.model.report.textures?.toLocaleString() ??
                              "—",
                          ],
                          [
                            "Draw calls",
                            graph.model.report.drawCalls?.toLocaleString() ??
                              "—",
                          ],
                          [
                            "Animations",
                            graph.model.report.animations.toLocaleString(),
                          ],
                          [
                            "Largest texture",
                            graph.model.report.maxTextureSize
                              ? `${graph.model.report.maxTextureSize}px`
                              : "—",
                          ],
                        ].map(([label, value]) => (
                          <s-box
                            key={label}
                            padding="base"
                            background="subdued"
                            borderRadius="base"
                          >
                            <s-text color="subdued">{label}</s-text>
                            <s-heading>{value}</s-heading>
                          </s-box>
                        ))}
                      </s-grid>

                      <s-grid
                        gridTemplateColumns="repeat(3,minmax(0,1fr))"
                        gap="base"
                      >
                        <s-box padding="base" border="base" borderRadius="base">
                          <s-text color="subdued">File size</s-text>
                          <s-text type="strong">
                            {graph.model.report.fileSizeBytes
                              ? `${(graph.model.report.fileSizeBytes / 1024 / 1024).toFixed(2)} MB`
                              : "—"}
                          </s-text>
                        </s-box>
                        <s-box padding="base" border="base" borderRadius="base">
                          <s-text color="subdued">UV coverage</s-text>
                          <s-text type="strong">
                            {graph.model.report.hasUv === undefined
                              ? "—"
                              : graph.model.report.hasUv
                                ? "UVs detected"
                                : "Missing UVs"}
                          </s-text>
                        </s-box>
                        <s-box padding="base" border="base" borderRadius="base">
                          <s-text color="subdued">Dimensions</s-text>
                          <s-text type="strong">
                            {graph.model.report.dimensions
                              ? `${graph.model.report.dimensions.width.toFixed(2)} × ${graph.model.report.dimensions.height.toFixed(2)} × ${graph.model.report.dimensions.depth.toFixed(2)} ${graph.model.report.dimensions.unit ?? "m"}`
                              : "—"}
                          </s-text>
                        </s-box>
                      </s-grid>

                      {(graph.model.report.warnings?.length ?? 0) > 0 && (
                        <s-grid gap="small-200">
                          {graph.model.report.warnings?.map((warning) => (
                            <s-banner key={warning} tone="warning">
                              <s-paragraph>{warning}</s-paragraph>
                            </s-banner>
                          ))}
                        </s-grid>
                      )}
                    </s-grid>
                  ) : (
                    <s-banner tone="info">
                      <s-paragraph>
                        This model is linked, but it has not been analyzed yet.
                        Open 3D Studio and publish once to persist its
                        model-health report.
                      </s-paragraph>
                      <s-button
                        href={`/app?productId=${encodeURIComponent(data.product.shopifyProductId)}`}
                        variant="primary"
                      >
                        Analyze in 3D Studio
                      </s-button>
                    </s-banner>
                  )
                ) : (
                  <s-banner tone="info">
                    <s-paragraph>
                      No model is linked to the product graph yet. Use 3D Studio
                      to upload a GLB, analyze it, and persist the report to
                      this draft.
                    </s-paragraph>
                    <s-button
                      href={`/app?productId=${encodeURIComponent(data.product.shopifyProductId)}`}
                      variant="primary"
                    >
                      Open 3D Studio
                    </s-button>
                  </s-banner>
                )}
              </s-section>

              {graph.model.report && (
                <s-section heading="Analysis suggestions">
                  <s-stack gap="base">
                    <s-banner tone="info">
                      <s-paragraph>
                        Suggestions are deterministic and review-only. Nothing
                        here mutates the draft until a merchant explicitly
                        applies it.
                      </s-paragraph>
                    </s-banner>
                    {graph.model.report.suggestions?.length ? (
                      <s-grid gap="small-200">
                        {graph.model.report.suggestions
                          .slice(0, 20)
                          .map((item) => (
                            <s-box
                              key={item.id}
                              padding="base"
                              border="base"
                              borderRadius="base"
                            >
                              <s-grid
                                gridTemplateColumns="1fr auto auto"
                                gap="base"
                                alignItems="center"
                              >
                                <s-grid gap="small-100">
                                  <s-text type="strong">{item.title}</s-text>
                                  <s-text color="subdued">{item.detail}</s-text>
                                </s-grid>
                                <s-badge>{item.kind.replace("_", " ")}</s-badge>
                                <s-badge
                                  tone={
                                    item.confidence === "high"
                                      ? "success"
                                      : "info"
                                  }
                                >
                                  {item.confidence}
                                </s-badge>
                              </s-grid>
                            </s-box>
                          ))}
                      </s-grid>
                    ) : (
                      <s-paragraph>
                        No structural or optimization suggestions were generated
                        for this model.
                      </s-paragraph>
                    )}
                  </s-stack>
                </s-section>
              )}
            </>
          )}

          {data.section === "materials" && (
            <>
              <s-section heading="Reusable material library">
                <Form method="post">
                  <input type="hidden" name="intent" value="create-material" />
                  <s-grid
                    gridTemplateColumns="1fr 180px 140px auto"
                    gap="base"
                    alignItems="end"
                  >
                    <s-text-field
                      name="name"
                      label="Material name"
                      placeholder="Anthracite RAL 7016"
                    />
                    <s-text-field
                      name="category"
                      label="Category"
                      value="Custom"
                    />
                    <s-color-field
                      name="swatch"
                      label="Swatch"
                      value="#808080"
                    />
                    <s-button type="submit" variant="primary">
                      Add material
                    </s-button>
                  </s-grid>
                </Form>
                <s-box paddingBlockStart="base">
                  <s-stack direction="inline" gap="small-100">
                    {data.materials.slice(0, 24).map((material) => (
                      <s-badge key={material.id}>
                        {material.category} · {material.name}
                      </s-badge>
                    ))}
                  </s-stack>
                </s-box>
              </s-section>
              <s-section heading="Material slots">
                {graph.materialSlots.length ? (
                  <s-grid gap="small-200">
                    {graph.materialSlots.map((slot) => (
                      <s-box
                        key={slot.id}
                        padding="base"
                        border="base"
                        borderRadius="base"
                      >
                        <s-grid gridTemplateColumns="1fr auto" gap="base">
                          <s-text type="strong">{slot.name}</s-text>
                          <s-badge>{slot.meshRefs.length} meshes</s-badge>
                        </s-grid>
                      </s-box>
                    ))}
                  </s-grid>
                ) : (
                  <s-paragraph>
                    No material slots yet. Model analysis can create these from
                    shared materials.
                  </s-paragraph>
                )}
              </s-section>
            </>
          )}

          {data.section === "components" && (
            <s-section heading="Component tree">
              {components.length ? (
                <s-table>
                  <s-table-header-row>
                    <s-table-header>Component</s-table-header>
                    <s-table-header>Kind</s-table-header>
                    <s-table-header>Meshes</s-table-header>
                    <s-table-header>SKU</s-table-header>
                  </s-table-header-row>
                  <s-table-body>
                    {components.map((component) => (
                      <s-table-row key={component.id}>
                        <s-table-cell>{`${"— ".repeat(component.depth)}${component.name}`}</s-table-cell>
                        <s-table-cell>{component.kind}</s-table-cell>
                        <s-table-cell>
                          {component.meshRefs.join(", ") || "—"}
                        </s-table-cell>
                        <s-table-cell>{component.sku ?? "—"}</s-table-cell>
                      </s-table-row>
                    ))}
                  </s-table-body>
                </s-table>
              ) : (
                <s-paragraph>No components yet.</s-paragraph>
              )}
            </s-section>
          )}

          {data.section === "options" && (
            <div className="c3d-friendly-stack">
              <section className="c3d-friendly-hero">
                <div>
                  <div className="c3d-admin-eyebrow">Easy setup</div>
                  <h3>What should customers be able to choose?</h3>
                  <p>
                    Use normal business language. Configure3D creates the IDs,
                    paths, defaults, and Product Graph structure automatically.
                  </p>
                </div>
                <div className="c3d-friendly-hero-examples">
                  <span>Color</span>
                  <span>Size</span>
                  <span>Finish</span>
                  <span>Custom text</span>
                  <span>Yes / no add-on</span>
                </div>
              </section>

              <section className="c3d-friendly-builder-card">
                <div className="c3d-friendly-builder-copy">
                  <strong>Create a customer choice</strong>
                  <small>
                    Example: “Frame color” with Black, White, Anthracite.
                  </small>
                </div>
                <Form method="post" className="c3d-friendly-option-form">
                  <input
                    type="hidden"
                    name="intent"
                    value="add-friendly-option"
                  />
                  <label>
                    <span>What is the customer choosing?</span>
                    <input name="label" placeholder="Frame color" required />
                  </label>
                  <label>
                    <span>What kind of choice is it?</span>
                    <select name="friendlyType" defaultValue="color">
                      <option value="color">A color</option>
                      <option value="size">A size</option>
                      <option value="material">A finish / material</option>
                      <option value="choice">A normal choice</option>
                      <option value="text">Customer enters text</option>
                      <option value="yesno">Simple yes / no</option>
                    </select>
                  </label>
                  <label className="is-wide">
                    <span>Available choices</span>
                    <input
                      name="choices"
                      placeholder="Black, White, Anthracite"
                    />
                    <small>
                      Separate choices with commas. Leave this empty for text,
                      yes/no, or file upload.
                    </small>
                  </label>
                  <label className="c3d-friendly-check">
                    <input type="checkbox" name="required" />
                    <span>Customer must choose this before adding to cart</span>
                  </label>
                  <s-button type="submit" variant="primary">
                    Add customer choice
                  </s-button>
                </Form>
              </section>

              <section className="c3d-friendly-existing">
                <header>
                  <div>
                    <div className="c3d-admin-eyebrow">Storefront choices</div>
                    <h3>{graph.attributes.length} customer choices</h3>
                    <p>
                      These are the controls shoppers will use while configuring
                      the product.
                    </p>
                  </div>
                </header>
                {graph.attributes.length ? (
                  <div className="c3d-friendly-option-list">
                    {graph.attributes.map((option) => (
                      <article
                        className="c3d-friendly-option-card"
                        key={option.id}
                      >
                        <div className="c3d-friendly-option-main">
                          <strong>{option.label}</strong>
                          <small>{friendlyOptionType(option.type)}</small>
                          {option.choices?.length ? (
                            <div className="c3d-friendly-choice-pills">
                              {option.choices.slice(0, 8).map((choice) => (
                                <span key={choice.id}>{choice.label}</span>
                              ))}
                              {option.choices.length > 8 && (
                                <span>+{option.choices.length - 8} more</span>
                              )}
                            </div>
                          ) : (
                            <div className="c3d-friendly-choice-pills">
                              <span>
                                {option.type === "text"
                                  ? "Customer types a value"
                                  : option.type === "file_upload"
                                    ? "Customer uploads a file"
                                    : option.type === "checkbox"
                                      ? "Yes / no"
                                      : "No preset choices yet"}
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="c3d-friendly-option-state">
                          <span
                            className={`c3d-admin-pill ${option.required ? "is-info" : ""}`}
                          >
                            {option.required ? "Required" : "Optional"}
                          </span>
                          {option.defaultValue !== undefined && (
                            <span className="c3d-admin-pill">
                              Default: {decisionValue(option.defaultValue)}
                            </span>
                          )}
                        </div>
                        <details className="c3d-friendly-technical-details">
                          <summary>Technical details</summary>
                          <code>{option.path}</code>
                          <span>{option.type}</span>
                          <span>ID: {option.id}</span>
                        </details>
                        <Form method="post">
                          <input
                            type="hidden"
                            name="intent"
                            value="delete-option"
                          />
                          <input
                            type="hidden"
                            name="optionId"
                            value={option.id}
                          />
                          <s-button
                            type="submit"
                            variant="tertiary"
                            tone="critical"
                          >
                            Remove
                          </s-button>
                        </Form>
                      </article>
                    ))}
                  </div>
                ) : (
                  <div className="c3d-resource-empty">
                    <strong>No customer choices yet</strong>
                    <span>
                      Start with something simple like color or size. You can
                      add rules and pricing after the choices exist.
                    </span>
                  </div>
                )}
              </section>

              <details className="c3d-friendly-advanced">
                <summary>Advanced option editor</summary>
                <div className="c3d-friendly-advanced-body">
                  <p>
                    For developers and advanced product teams: create a raw
                    attribute type directly. Configure3D still validates it
                    before save and publish.
                  </p>
                  <Form method="post">
                    <input type="hidden" name="intent" value="add-option" />
                    <s-grid
                      gridTemplateColumns="1fr 220px auto"
                      gap="base"
                      alignItems="end"
                    >
                      <s-text-field
                        name="label"
                        label="Option label"
                        placeholder="Frame color"
                      />
                      <s-select
                        name="optionType"
                        label="Attribute type"
                        value="buttons"
                      >
                        <s-option value="color">Color</s-option>
                        <s-option value="material">Material</s-option>
                        <s-option value="component">Component</s-option>
                        <s-option value="buttons">Buttons</s-option>
                        <s-option value="dropdown">Dropdown</s-option>
                        <s-option value="text">Text</s-option>
                        <s-option value="number">Number</s-option>
                        <s-option value="dimensions">Dimensions</s-option>
                        <s-option value="checkbox">Checkbox</s-option>
                        <s-option value="multi_select">Multi-select</s-option>
                        <s-option value="file_upload">File upload</s-option>
                      </s-select>
                      <s-button type="submit" variant="tertiary">
                        Add advanced option
                      </s-button>
                    </s-grid>
                  </Form>
                </div>
              </details>
            </div>
          )}

          {data.section === "intelligence" && decisionLens && (
            <div className="c3d-decision-stack">
              <section className="c3d-decision-hero">
                <div>
                  <div className="c3d-admin-eyebrow">
                    Predictive configuration intelligence
                  </div>
                  <h3>See the consequence before the click</h3>
                  <p>
                    Decision Lens runs deterministic what-if simulations against
                    the same Product Graph, rule engine, pricing engine,
                    production rules, and Shopify mappings used by Configure3D.
                    It does not invent AI answers.
                  </p>
                </div>
                <div className="c3d-decision-hero-side">
                  <span className="c3d-admin-pill is-success">
                    Deterministic
                  </span>
                  <span className="c3d-admin-pill">Explainable</span>
                  <strong>
                    {new Intl.NumberFormat(undefined, {
                      style: "currency",
                      currency: decisionLens.currency,
                    }).format(decisionLens.baselinePrice)}
                  </strong>
                  <small>Default-state baseline</small>
                  <a
                    className="c3d-decision-passport-link"
                    href={`/app/products/${data.product.id}/passport`}
                  >
                    Download Configuration Passport ↓
                  </a>
                </div>
              </section>

              <div className="c3d-kpi-grid">
                <div className="c3d-kpi-card">
                  <div className="c3d-kpi-label">Choices simulated</div>
                  <div className="c3d-kpi-value">
                    {decisionLens.totals.choicesAnalyzed}
                  </div>
                  <div className="c3d-kpi-meta">
                    Across options with defined choices
                  </div>
                </div>
                <div className="c3d-kpi-card">
                  <div className="c3d-kpi-label">Price consequences</div>
                  <div className="c3d-kpi-value">
                    {decisionLens.totals.choicesWithPriceImpact}
                  </div>
                  <div className="c3d-kpi-meta">
                    Choices that change authoritative price
                  </div>
                </div>
                <div className="c3d-kpi-card">
                  <div className="c3d-kpi-label">Rule consequences</div>
                  <div className="c3d-kpi-value">
                    {decisionLens.totals.choicesWithRuleImpact}
                  </div>
                  <div className="c3d-kpi-meta">
                    Choices that trigger or release rules
                  </div>
                </div>
                <div className="c3d-kpi-card">
                  <div className="c3d-kpi-label">Production consequences</div>
                  <div className="c3d-kpi-value">
                    {decisionLens.totals.choicesWithProductionImpact}
                  </div>
                  <div className="c3d-kpi-meta">
                    Choices that change conditional BOM output
                  </div>
                </div>
              </div>

              <s-section heading="Pricing evidence">
                <div className="c3d-decision-price-trace">
                  <div className="c3d-decision-price-row">
                    <span>
                      <strong>Base expression</strong>
                      <small>{decisionLens.pricingTrace.base.type}</small>
                    </span>
                    <strong>
                      {new Intl.NumberFormat(undefined, {
                        style: "currency",
                        currency: decisionLens.currency,
                      }).format(decisionLens.pricingTrace.base.value)}
                    </strong>
                  </div>
                  {decisionLens.pricingTrace.pricingRules.map((rule) => (
                    <div className="c3d-decision-price-row" key={rule.id}>
                      <span>
                        <strong>{rule.name}</strong>
                        <small>
                          {rule.matched
                            ? `Matched · ${rule.mode}`
                            : "Not matched"}
                        </small>
                      </span>
                      <span
                        className={`c3d-admin-pill ${rule.matched ? "is-success" : ""}`}
                      >
                        {rule.matched
                          ? `${rule.delta >= 0 ? "+" : ""}${new Intl.NumberFormat(undefined, { style: "currency", currency: decisionLens.currency }).format(rule.delta)}`
                          : "No effect"}
                      </span>
                    </div>
                  ))}
                  {decisionLens.pricingTrace.ruleActionAdjustments.map(
                    (adjustment) => (
                      <div
                        className="c3d-decision-price-row"
                        key={`${adjustment.ruleId}-${adjustment.amount}`}
                      >
                        <span>
                          <strong>{adjustment.ruleName}</strong>
                          <small>Rule action price adjustment</small>
                        </span>
                        <span className="c3d-admin-pill is-info">
                          {adjustment.amount >= 0 ? "+" : ""}
                          {new Intl.NumberFormat(undefined, {
                            style: "currency",
                            currency: decisionLens.currency,
                          }).format(adjustment.amount)}
                        </span>
                      </div>
                    ),
                  )}
                </div>
              </s-section>

              {decisionLens.attributes.length ? (
                decisionLens.attributes.map((attribute) => (
                  <section
                    className="c3d-decision-attribute"
                    key={attribute.attributeId}
                  >
                    <header>
                      <div>
                        <div className="c3d-admin-eyebrow">
                          Option simulation
                        </div>
                        <h3>{attribute.attributeLabel}</h3>
                        <code>{attribute.path}</code>
                      </div>
                      <span className="c3d-admin-pill">
                        {attribute.choices.length} what-if states
                      </span>
                    </header>
                    <div className="c3d-decision-choice-list">
                      {attribute.choices.map((choice) => {
                        const impactCount =
                          choice.rulesTriggered.length +
                          choice.rulesReleased.length +
                          choice.requirementsAdded.length +
                          choice.requirementsRemoved.length +
                          choice.productionAdded.length +
                          choice.productionRemoved.length +
                          choice.effects.length;
                        const variantChanged =
                          JSON.stringify(choice.variantMatchesBefore) !==
                          JSON.stringify(choice.variantMatchesAfter);
                        return (
                          <details
                            className="c3d-decision-choice"
                            key={choice.choiceId}
                          >
                            <summary>
                              <span className="c3d-decision-choice-main">
                                <strong>{choice.choiceLabel}</strong>
                                <small>
                                  {impactCount
                                    ? `${impactCount} deterministic consequences`
                                    : "No side effects from the default state"}
                                </small>
                              </span>
                              <span
                                className={`c3d-decision-delta ${choice.priceDelta > 0 ? "is-up" : choice.priceDelta < 0 ? "is-down" : ""}`}
                              >
                                {choice.priceDelta === 0
                                  ? "No price change"
                                  : `${choice.priceDelta > 0 ? "+" : ""}${new Intl.NumberFormat(undefined, { style: "currency", currency: decisionLens.currency }).format(choice.priceDelta)}`}
                              </span>
                              <span className="c3d-decision-total">
                                <small>Result</small>
                                <strong>
                                  {new Intl.NumberFormat(undefined, {
                                    style: "currency",
                                    currency: decisionLens.currency,
                                  }).format(choice.priceAfter)}
                                </strong>
                              </span>
                              <span className="c3d-decision-chevron">⌄</span>
                            </summary>
                            <div className="c3d-decision-choice-body">
                              <div className="c3d-decision-impact-grid">
                                <div>
                                  <span>Rules triggered</span>
                                  <strong>
                                    {choice.rulesTriggered.length}
                                  </strong>
                                  <small>
                                    {choice.rulesTriggered
                                      .map((rule) => rule.name)
                                      .join(", ") || "None"}
                                  </small>
                                </div>
                                <div>
                                  <span>Rules released</span>
                                  <strong>{choice.rulesReleased.length}</strong>
                                  <small>
                                    {choice.rulesReleased
                                      .map((rule) => rule.name)
                                      .join(", ") || "None"}
                                  </small>
                                </div>
                                <div>
                                  <span>Requirements</span>
                                  <strong>
                                    {choice.requirementsAdded.length +
                                      choice.requirementsRemoved.length}
                                  </strong>
                                  <small>
                                    {[
                                      ...choice.requirementsAdded.map(
                                        (item) => `+ ${item}`,
                                      ),
                                      ...choice.requirementsRemoved.map(
                                        (item) => `− ${item}`,
                                      ),
                                    ].join(", ") || "No change"}
                                  </small>
                                </div>
                                <div>
                                  <span>Production/BOM</span>
                                  <strong>
                                    {choice.productionAdded.length +
                                      choice.productionRemoved.length}
                                  </strong>
                                  <small>
                                    {[
                                      ...choice.productionAdded.map(
                                        (item) => `+ ${item.sku ?? item.label}`,
                                      ),
                                      ...choice.productionRemoved.map(
                                        (item) => `− ${item.sku ?? item.label}`,
                                      ),
                                    ].join(", ") || "No change"}
                                  </small>
                                </div>
                                <div>
                                  <span>Shopify mapping</span>
                                  <strong>
                                    {variantChanged ? "Changes" : "Stable"}
                                  </strong>
                                  <small>
                                    {choice.variantMatchesAfter.length
                                      ? `${choice.variantMatchesAfter.length} matching variant mapping(s)`
                                      : "No matching mapping"}
                                  </small>
                                </div>
                                <div>
                                  <span>UI / state effects</span>
                                  <strong>{choice.effects.length}</strong>
                                  <small>
                                    {choice.effects
                                      .slice(0, 3)
                                      .map(
                                        (effect) =>
                                          `${effect.kind}:${effect.target}`,
                                      )
                                      .join(", ") || "No side effects"}
                                  </small>
                                </div>
                              </div>

                              {choice.explanation.length ? (
                                <div className="c3d-decision-evidence">
                                  <div className="c3d-admin-eyebrow">
                                    Why this happens
                                  </div>
                                  {choice.explanation
                                    .slice(0, 6)
                                    .map((rule) => (
                                      <div
                                        className="c3d-decision-rule"
                                        key={rule.id}
                                      >
                                        <div className="c3d-decision-rule-head">
                                          <span>
                                            <strong>{rule.name}</strong>
                                            <small>
                                              priority {rule.priority} ·{" "}
                                              {rule.actions.length} action
                                              {rule.actions.length === 1
                                                ? ""
                                                : "s"}
                                            </small>
                                          </span>
                                          <span
                                            className={`c3d-admin-pill ${rule.matched ? "is-success" : "is-warning"}`}
                                          >
                                            {rule.matched
                                              ? "Matched"
                                              : "Released"}
                                          </span>
                                        </div>
                                        <div className="c3d-decision-condition-list">
                                          {flattenDecisionEvidence(
                                            rule.when,
                                          ).map((condition, index) => (
                                            <div
                                              className="c3d-decision-condition"
                                              key={`${rule.id}-${condition.field}-${index}`}
                                              style={{
                                                paddingInlineStart: `${condition.depth * 12}px`,
                                              }}
                                            >
                                              <span
                                                className={`c3d-admin-status-dot ${condition.passed ? "is-good" : "is-warning"}`}
                                              />
                                              <code>{condition.field}</code>
                                              <span>{condition.operator}</span>
                                              <span>
                                                <small>actual</small>
                                                {decisionValue(
                                                  condition.actual,
                                                )}
                                              </span>
                                              <span>
                                                <small>expected</small>
                                                {decisionValue(
                                                  condition.expected,
                                                )}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    ))}
                                </div>
                              ) : null}
                            </div>
                          </details>
                        );
                      })}
                    </div>
                  </section>
                ))
              ) : (
                <s-section heading="Decision Lens">
                  <div className="c3d-resource-empty">
                    <strong>No choice-based options to simulate yet</strong>
                    <span>
                      Add button, dropdown, color, material, component, or
                      image-swatch choices in Options. Decision Lens will
                      automatically simulate their consequences.
                    </span>
                  </div>
                </s-section>
              )}
            </div>
          )}

          {data.section === "rules" && (
            <div className="c3d-rule-builder">
              <section className="c3d-rule-summary">
                <div>
                  <div className="c3d-admin-eyebrow">Visual rule builder</div>
                  <h3>IF conditions → THEN consequences</h3>
                  <p>
                    Rules below are the canonical Product Graph rules used by
                    Decision Lens, pricing, production, and the storefront
                    runtime.
                  </p>
                </div>
                <div className="c3d-rule-summary-metrics">
                  <span>
                    <strong>{graph.rules.length}</strong>
                    <small>Total rules</small>
                  </span>
                  <span>
                    <strong>{ruleDiagnostics.enabledRules}</strong>
                    <small>Enabled</small>
                  </span>
                  <span
                    className={ruleDiagnostics.errors ? "is-danger" : "is-good"}
                  >
                    <strong>{ruleDiagnostics.errors}</strong>
                    <small>Conflicts</small>
                  </span>
                  <span
                    className={
                      ruleDiagnostics.warnings ? "is-warning" : "is-good"
                    }
                  >
                    <strong>{ruleDiagnostics.warnings}</strong>
                    <small>Warnings</small>
                  </span>
                </div>
              </section>

              <section className="c3d-friendly-rule-card">
                <div className="c3d-friendly-builder-copy">
                  <div>
                    <div className="c3d-admin-eyebrow">Easy rule</div>
                    <strong>
                      When a customer chooses something, what should happen?
                    </strong>
                    <small>
                      No paths or IDs needed. Configure3D translates this into
                      the same deterministic rule engine used in production.
                    </small>
                  </div>
                </div>
                {friendlyRuleAttributes.length ? (
                  <Form method="post" className="c3d-friendly-rule-form">
                    <input
                      type="hidden"
                      name="intent"
                      value="add-friendly-rule"
                    />
                    <label>
                      <span>When the customer is choosing…</span>
                      <select
                        name="attributeId"
                        required
                        defaultValue={graph.attributes[0]?.id ?? ""}
                      >
                        {graph.attributes.map((attribute) => (
                          <option key={attribute.id} value={attribute.id}>
                            {attribute.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>…and the choice is</span>
                      <input
                        name="choiceValue"
                        list="c3d-friendly-rule-values"
                        placeholder="Black"
                        required
                      />
                    </label>
                    <label>
                      <span>Then</span>
                      <select name="friendlyEffect" defaultValue="show-part">
                        <option value="show-part">Show a product part</option>
                        <option value="hide-part">Hide a product part</option>
                        <option value="require-part">
                          Require a product part
                        </option>
                        <option value="add-price">Add to the price</option>
                        <option value="discount-price">
                          Discount the price
                        </option>
                      </select>
                    </label>
                    <label>
                      <span>Affected part</span>
                      <select
                        name="componentId"
                        defaultValue={components[0]?.id ?? ""}
                      >
                        <option value="">Choose a part</option>
                        {components.map((component) => (
                          <option key={component.id} value={component.id}>
                            {component.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>Price amount ({graph.pricing.currency})</span>
                      <input
                        name="amount"
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="50"
                      />
                    </label>
                    <label className="is-wide">
                      <span>Rule name (optional)</span>
                      <input
                        name="name"
                        placeholder="Configure3D can name it automatically"
                      />
                    </label>
                    <datalist id="c3d-friendly-rule-values">
                      {friendlyRuleAttributes.flatMap((attribute) =>
                        (attribute.choices ?? []).map((choice) => (
                          <option
                            key={`${attribute.id}-${choice.id}`}
                            value={String(choice.value)}
                          >
                            {attribute.label}: {choice.label}
                          </option>
                        )),
                      )}
                      <option value="true">Yes / enabled</option>
                      <option value="false">No / disabled</option>
                    </datalist>
                    <div className="c3d-friendly-rule-help is-wide">
                      <span>Tip</span>
                      <p>
                        For show/hide/require, choose a product part. For price
                        changes, enter an amount — the part field is ignored.
                      </p>
                    </div>
                    <s-button type="submit" variant="primary">
                      Create simple rule
                    </s-button>
                  </Form>
                ) : (
                  <div className="c3d-resource-empty">
                    <strong>Add a customer choice first</strong>
                    <span>
                      Rules become much easier when Configure3D can refer to
                      choices like “Frame color” or “Size” by name.
                    </span>
                    <Link
                      to={`/app/products/${data.product.id}?section=options`}
                      prefetch="intent"
                    >
                      Create customer choices →
                    </Link>
                  </div>
                )}
              </section>

              {ruleDiagnostics.diagnostics.length > 0 && (
                <section className="c3d-rule-diagnostics">
                  <div className="c3d-admin-eyebrow">Rule diagnostics</div>
                  {ruleDiagnostics.diagnostics.map((item) => (
                    <div
                      className={`c3d-rule-diagnostic is-${item.severity}`}
                      key={item.id}
                    >
                      <span>
                        {item.severity === "error"
                          ? "!"
                          : item.severity === "warning"
                            ? "△"
                            : "i"}
                      </span>
                      <div>
                        <strong>{item.title}</strong>
                        <small>{item.detail}</small>
                      </div>
                    </div>
                  ))}
                </section>
              )}

              <details className="c3d-rule-create c3d-friendly-advanced">
                <summary>
                  Advanced rule editor · IDs, paths & raw actions
                </summary>
                <Form method="post" className="c3d-rule-create-form">
                  <input type="hidden" name="intent" value="add-rule" />
                  <label className="c3d-rule-field c3d-rule-name">
                    <span>Rule name</span>
                    <input
                      name="name"
                      placeholder="Large roof needs support"
                      required
                    />
                  </label>
                  <div className="c3d-rule-flow">
                    <span className="c3d-rule-token is-if">IF</span>
                    <label className="c3d-rule-field">
                      <span>Field</span>
                      <input
                        name="field"
                        placeholder="dimensions.width"
                        required
                      />
                    </label>
                    <label className="c3d-rule-field">
                      <span>Operator</span>
                      <select name="operator" defaultValue="gte">
                        <option value="eq">equals</option>
                        <option value="neq">not equal</option>
                        <option value="gt">greater than</option>
                        <option value="gte">at least</option>
                        <option value="lt">less than</option>
                        <option value="lte">at most</option>
                        <option value="contains">contains</option>
                        <option value="truthy">truthy</option>
                        <option value="falsy">falsy</option>
                      </select>
                    </label>
                    <label className="c3d-rule-field">
                      <span>Value</span>
                      <input name="value" placeholder="4" />
                    </label>
                    <span className="c3d-rule-arrow">→</span>
                    <span className="c3d-rule-token is-then">THEN</span>
                    <label className="c3d-rule-field">
                      <span>Action</span>
                      <select name="actionType" defaultValue="require">
                        <option value="show">show</option>
                        <option value="hide">hide</option>
                        <option value="enable">enable</option>
                        <option value="disable">disable</option>
                        <option value="require">require</option>
                        <option value="set_value">set value</option>
                        <option value="set_material">set material</option>
                        <option value="set_component">set component</option>
                        <option value="price_adjustment">adjust price</option>
                        <option value="remove_price">remove price</option>
                      </select>
                    </label>
                    <label className="c3d-rule-field">
                      <span>Target</span>
                      <input name="target" placeholder="center-support" />
                    </label>
                    <label className="c3d-rule-field">
                      <span>Action value</span>
                      <input name="actionValue" placeholder="optional" />
                    </label>
                    <label className="c3d-rule-field">
                      <span>Price amount</span>
                      <input
                        name="amount"
                        type="number"
                        step="0.01"
                        defaultValue="0"
                      />
                    </label>
                  </div>
                  <s-button type="submit" variant="primary">
                    Create rule
                  </s-button>
                </Form>
              </details>

              <section className="c3d-rule-list">
                {graph.rules.length ? (
                  graph.rules.map((rule) => {
                    const preview = rulePreview.find(
                      (item) => item.id === rule.id,
                    );
                    return (
                      <article
                        className={`c3d-visual-rule${rule.enabled ? "" : " is-disabled"}`}
                        key={rule.id}
                      >
                        <header className="c3d-visual-rule-head">
                          <div>
                            <strong>{rule.name}</strong>
                            <small>
                              Priority {rule.priority} · {rule.when.operator} ·{" "}
                              {rule.when.conditions.length} condition
                              {rule.when.conditions.length === 1
                                ? ""
                                : "s"} · {rule.actions.length} action
                              {rule.actions.length === 1 ? "" : "s"}
                            </small>
                          </div>
                          <div className="c3d-visual-rule-status">
                            <span
                              className={`c3d-admin-pill ${preview?.matched ? "is-success" : ""}`}
                            >
                              {preview?.matched
                                ? "Matches default state"
                                : "Not matched now"}
                            </span>
                            <Form method="post">
                              <input
                                type="hidden"
                                name="intent"
                                value="toggle-rule"
                              />
                              <input
                                type="hidden"
                                name="ruleId"
                                value={rule.id}
                              />
                              <s-button type="submit" variant="tertiary">
                                {rule.enabled ? "Disable" : "Enable"}
                              </s-button>
                            </Form>
                            <Form method="post">
                              <input
                                type="hidden"
                                name="intent"
                                value="delete-rule"
                              />
                              <input
                                type="hidden"
                                name="ruleId"
                                value={rule.id}
                              />
                              <s-button
                                type="submit"
                                variant="tertiary"
                                tone="critical"
                              >
                                Remove
                              </s-button>
                            </Form>
                          </div>
                        </header>

                        <div className="c3d-rule-human-sentence">
                          <span>In plain English</span>
                          <strong>{friendlyRuleSentence(rule, graph)}</strong>
                        </div>
                        <details className="c3d-rule-technical-canvas">
                          <summary>View / edit technical logic</summary>
                          <div className="c3d-rule-canvas">
                            <div className="c3d-rule-lane">
                              <div className="c3d-rule-lane-head">
                                <span className="c3d-rule-token is-if">IF</span>
                                <Form
                                  method="post"
                                  className="c3d-rule-operator-form"
                                >
                                  <input
                                    type="hidden"
                                    name="intent"
                                    value="set-rule-operator"
                                  />
                                  <input
                                    type="hidden"
                                    name="ruleId"
                                    value={rule.id}
                                  />
                                  <select
                                    name="groupOperator"
                                    defaultValue={rule.when.operator}
                                    onChange={(event) =>
                                      event.currentTarget.form?.requestSubmit()
                                    }
                                  >
                                    <option value="AND">Match ALL</option>
                                    <option value="OR">Match ANY</option>
                                  </select>
                                </Form>
                              </div>
                              <div className="c3d-rule-chip-list">
                                {rule.when.conditions.map(
                                  (condition, index) => (
                                    <div
                                      className="c3d-rule-chip"
                                      key={`${rule.id}-condition-${index}`}
                                    >
                                      <span>{conditionSummary(condition)}</span>
                                      <Form method="post">
                                        <input
                                          type="hidden"
                                          name="intent"
                                          value="remove-rule-condition"
                                        />
                                        <input
                                          type="hidden"
                                          name="ruleId"
                                          value={rule.id}
                                        />
                                        <input
                                          type="hidden"
                                          name="conditionIndex"
                                          value={index}
                                        />
                                        <button
                                          type="submit"
                                          aria-label="Remove condition"
                                        >
                                          ×
                                        </button>
                                      </Form>
                                    </div>
                                  ),
                                )}
                              </div>
                              <details className="c3d-rule-inline-add">
                                <summary>+ condition</summary>
                                <Form method="post">
                                  <input
                                    type="hidden"
                                    name="intent"
                                    value="add-rule-condition"
                                  />
                                  <input
                                    type="hidden"
                                    name="ruleId"
                                    value={rule.id}
                                  />
                                  <input
                                    name="field"
                                    placeholder="attributes.finish"
                                    required
                                  />
                                  <select name="operator" defaultValue="eq">
                                    <option value="eq">=</option>
                                    <option value="neq">≠</option>
                                    <option value="gt">&gt;</option>
                                    <option value="gte">≥</option>
                                    <option value="lt">&lt;</option>
                                    <option value="lte">≤</option>
                                    <option value="contains">contains</option>
                                    <option value="truthy">truthy</option>
                                    <option value="falsy">falsy</option>
                                  </select>
                                  <input name="value" placeholder="value" />
                                  <button type="submit">Add</button>
                                </Form>
                              </details>
                            </div>

                            <div className="c3d-rule-flow-arrow">→</div>

                            <div className="c3d-rule-lane">
                              <div className="c3d-rule-lane-head">
                                <span className="c3d-rule-token is-then">
                                  THEN
                                </span>
                                <small>Applied by priority</small>
                              </div>
                              <div className="c3d-rule-chip-list">
                                {rule.actions.map((ruleAction, index) => (
                                  <div
                                    className="c3d-rule-chip is-action"
                                    key={`${rule.id}-action-${index}`}
                                  >
                                    <span>{actionSummary(ruleAction)}</span>
                                    <Form method="post">
                                      <input
                                        type="hidden"
                                        name="intent"
                                        value="remove-rule-action"
                                      />
                                      <input
                                        type="hidden"
                                        name="ruleId"
                                        value={rule.id}
                                      />
                                      <input
                                        type="hidden"
                                        name="actionIndex"
                                        value={index}
                                      />
                                      <button
                                        type="submit"
                                        aria-label="Remove action"
                                      >
                                        ×
                                      </button>
                                    </Form>
                                  </div>
                                ))}
                              </div>
                              <details className="c3d-rule-inline-add">
                                <summary>+ action</summary>
                                <Form method="post">
                                  <input
                                    type="hidden"
                                    name="intent"
                                    value="add-rule-action"
                                  />
                                  <input
                                    type="hidden"
                                    name="ruleId"
                                    value={rule.id}
                                  />
                                  <select
                                    name="actionType"
                                    defaultValue="require"
                                  >
                                    <option value="show">show</option>
                                    <option value="hide">hide</option>
                                    <option value="enable">enable</option>
                                    <option value="disable">disable</option>
                                    <option value="require">require</option>
                                    <option value="set_value">set value</option>
                                    <option value="set_material">
                                      set material
                                    </option>
                                    <option value="set_component">
                                      set component
                                    </option>
                                    <option value="price_adjustment">
                                      adjust price
                                    </option>
                                  </select>
                                  <input name="target" placeholder="target" />
                                  <input
                                    name="actionValue"
                                    placeholder="value / ID"
                                  />
                                  <input
                                    name="amount"
                                    type="number"
                                    step="0.01"
                                    placeholder="price"
                                  />
                                  <button type="submit">Add</button>
                                </Form>
                              </details>
                            </div>
                          </div>
                        </details>
                      </article>
                    );
                  })
                ) : (
                  <div className="c3d-resource-empty">
                    <strong>No rules yet</strong>
                    <span>
                      Create the first IF → THEN rule above. Rules stay
                      deterministic and can be explained by Decision Lens.
                    </span>
                  </div>
                )}
              </section>
            </div>
          )}

          {data.section === "pricing" && (
            <s-section heading="Pricing engine">
              <Form method="post">
                <input type="hidden" name="intent" value="update-base-price" />
                <s-grid
                  gridTemplateColumns="260px auto"
                  gap="base"
                  alignItems="end"
                >
                  <s-number-field
                    name="basePrice"
                    label={`Base price (${graph.pricing.currency})`}
                    value={String(basePrice)}
                    min={0}
                    step={0.01}
                  />
                  <s-button type="submit" variant="primary">
                    Save base price
                  </s-button>
                </s-grid>
              </Form>
              <s-box paddingBlockStart="base">
                <s-banner tone="info">
                  <s-paragraph>
                    Pricing expressions are stored as a safe AST (not eval
                    strings), so dimensions, area, volume, lookup tables and
                    AI-generated formulas can be validated before publish.
                  </s-paragraph>
                </s-banner>
              </s-box>
              <s-box paddingBlockStart="base">
                <s-grid gap="small-200">
                  {graph.pricing.rules.map((rule) => (
                    <s-box
                      key={rule.id}
                      padding="base"
                      border="base"
                      borderRadius="base"
                    >
                      <s-grid gridTemplateColumns="1fr auto">
                        <s-text type="strong">{rule.name}</s-text>
                        <s-badge>{rule.mode}</s-badge>
                      </s-grid>
                    </s-box>
                  ))}
                </s-grid>
              </s-box>
            </s-section>
          )}

          {data.section === "commerce" && (
            <s-section heading="Shopify commerce mappings">
              <s-stack gap="base">
                <s-banner tone="success">
                  <s-paragraph>
                    Product graph is linked to {data.product.shopifyProductId}.
                    Production publish writes a compact authoritative commerce
                    snapshot for Shopify Functions.
                  </s-paragraph>
                </s-banner>
                <s-grid
                  gridTemplateColumns="repeat(3,minmax(0,1fr))"
                  gap="base"
                >
                  <s-box
                    padding="base"
                    background="subdued"
                    borderRadius="base"
                  >
                    <s-text color="subdued">Variant mappings</s-text>
                    <s-heading>
                      {graph.commerce.variantMappings.length}
                    </s-heading>
                  </s-box>
                  <s-box
                    padding="base"
                    background="subdued"
                    borderRadius="base"
                  >
                    <s-text color="subdued">Markets</s-text>
                    <s-heading>
                      {graph.commerce.marketAware ? "Ready" : "Off"}
                    </s-heading>
                  </s-box>
                  <s-box
                    padding="base"
                    background="subdued"
                    borderRadius="base"
                  >
                    <s-text color="subdued">B2B</s-text>
                    <s-heading>
                      {graph.commerce.b2bAware ? "Ready" : "Planned"}
                    </s-heading>
                  </s-box>
                </s-grid>
              </s-stack>
            </s-section>
          )}

          {data.section === "production" && (
            <s-section heading="Production">
              <s-stack gap="base">
                <s-paragraph>
                  BOM rules and manufacturing metadata live in the same product
                  graph, so production output can be generated from the exact
                  purchased configuration.
                </s-paragraph>
                {graph.production.bomRules.length ? (
                  <s-grid gap="small-200">
                    {graph.production.bomRules.map((rule) => (
                      <s-box
                        key={rule.id}
                        padding="base"
                        border="base"
                        borderRadius="base"
                      >
                        <s-text type="strong">{rule.label}</s-text>
                      </s-box>
                    ))}
                  </s-grid>
                ) : (
                  <s-banner tone="info">
                    <s-paragraph>
                      No BOM rules yet. The schema is ready for quantity
                      expressions, SKU mapping and conditional production lines.
                    </s-paragraph>
                  </s-banner>
                )}
              </s-stack>
            </s-section>
          )}

          {data.section === "analytics" && (
            <s-section heading="Analytics">
              <s-banner tone="info">
                <s-paragraph>
                  Event-level analytics architecture is next: configurator open,
                  option select, completion, add-to-cart, checkout and purchase
                  — keyed to configuration and product version rather than page
                  views only.
                </s-paragraph>
              </s-banner>
            </s-section>
          )}

          {data.section === "health" && (
            <s-section heading="Configurator health">
              <s-stack gap="base">
                <s-grid
                  gridTemplateColumns="auto 1fr"
                  gap="base"
                  alignItems="center"
                >
                  <s-heading>{data.qa.score}/100</s-heading>
                  <s-badge tone={data.qa.valid ? "success" : "critical"}>
                    {data.qa.valid ? "Publishable" : "Blocked"}
                  </s-badge>
                </s-grid>
                {data.qa.issues.length ? (
                  <s-grid gap="small-200">
                    {data.qa.issues.map((issue) => (
                      <s-banner
                        key={issue.id}
                        tone={
                          issue.severity === "error"
                            ? "critical"
                            : issue.severity === "warning"
                              ? "warning"
                              : "info"
                        }
                      >
                        <s-paragraph>{issue.message}</s-paragraph>
                        {issue.fix && (
                          <s-text color="subdued">Fix: {issue.fix}</s-text>
                        )}
                      </s-banner>
                    ))}
                  </s-grid>
                ) : (
                  <s-banner tone="success">
                    <s-paragraph>
                      No graph integrity issues detected.
                    </s-paragraph>
                  </s-banner>
                )}
                <Form method="post">
                  <input type="hidden" name="intent" value="run-qa" />
                  <s-button type="submit" variant="primary">
                    Run QA again
                  </s-button>
                </Form>
              </s-stack>
            </s-section>
          )}

          {data.section === "settings" && (
            <>
              <s-section heading="Experience settings">
                <Form method="post">
                  <input
                    type="hidden"
                    name="intent"
                    value="update-experience"
                  />
                  <s-grid
                    gridTemplateColumns="240px repeat(3,auto) auto"
                    gap="base"
                    alignItems="end"
                  >
                    <s-select
                      name="defaultCamera"
                      label="Default camera"
                      value={graph.experience.defaultCamera}
                    >
                      <s-option value="iso">Isometric</s-option>
                      <s-option value="front">Front</s-option>
                      <s-option value="side">Side</s-option>
                      <s-option value="top">Top</s-option>
                    </s-select>
                    <s-checkbox
                      name="explode"
                      label="Explode"
                      checked={graph.experience.explode}
                    />
                    <s-checkbox
                      name="dimensions"
                      label="Dimensions"
                      checked={graph.experience.dimensions}
                    />
                    <s-checkbox
                      name="hotspots"
                      label="Hotspots"
                      checked={graph.experience.hotspots}
                    />
                    <s-button type="submit" variant="primary">
                      Save
                    </s-button>
                  </s-grid>
                </Form>
              </s-section>
              <s-section heading="Version history">
                <s-grid gap="small-200">
                  {data.versions.map((version) => (
                    <s-box
                      key={version.id}
                      padding="base"
                      border="base"
                      borderRadius="base"
                    >
                      <s-grid
                        gridTemplateColumns="1fr auto auto"
                        gap="base"
                        alignItems="center"
                      >
                        <s-grid gap="small-100">
                          <s-text type="strong">
                            v{version.versionNumber} · {version.stage}
                          </s-text>
                          <s-text color="subdued">
                            {version.changeSummary ?? "No summary"}
                          </s-text>
                        </s-grid>
                        {version.publishedAt && (
                          <s-badge tone="success">Published</s-badge>
                        )}
                        {version.stage !== "DRAFT" && (
                          <Form method="post">
                            <input
                              type="hidden"
                              name="intent"
                              value="rollback"
                            />
                            <input
                              type="hidden"
                              name="versionId"
                              value={version.id}
                            />
                            <s-button type="submit" variant="tertiary">
                              Restore as draft
                            </s-button>
                          </Form>
                        )}
                      </s-grid>
                    </s-box>
                  ))}
                </s-grid>
              </s-section>
            </>
          )}
        </main>
      </div>
    </s-page>
  );
}
