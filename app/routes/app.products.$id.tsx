import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  compileCommerceSnapshot,
  getConfiguratorProductForShop,
  graphToLegacyConfig,
  latestDraft,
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
  ["builder", "Builder"],
  ["3d", "3D"],
  ["materials", "Materials"],
  ["components", "Components"],
  ["options", "Options"],
  ["rules", "Rules"],
  ["pricing", "Pricing"],
  ["commerce", "Commerce"],
  ["production", "Production"],
  ["analytics", "Analytics"],
  ["health", "Health"],
  ["settings", "Settings"],
] as const;

type Section = (typeof SECTIONS)[number][0];

function actor(session: any) {
  return session.shop;
}

async function loadWorkspace(id: string, shop: string) {
  const product = await getConfiguratorProductForShop(id, shop);
  if (!product)
    throw new Response("Configurator product not found", { status: 404 });
  const draft = latestDraft(product);
  const source = draft ?? product.activeVersion;
  if (!source)
    throw new Response("No configuration version exists", { status: 409 });
  const graph = productGraphSchema.parse(source.graph) as ProductGraph;
  return { product, draft: draft ?? source, graph };
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const id = params.id;
  if (!id) throw new Response("Missing product ID", { status: 400 });
  const { product, draft, graph } = await loadWorkspace(id, session.shop);
  const url = new URL(request.url);
  const requested = url.searchParams.get("section") as Section | null;
  const section: Section = SECTIONS.some(([key]) => key === requested)
    ? requested!
    : "overview";
  const materials = await prisma.materialPreset.findMany({
    where: { shop: session.shop },
    orderBy: [{ category: "asc" }, { name: "asc" }],
    take: 200,
  });
  const qa = runQa(graph);
  return {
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
    versions: product.versions.map((version) => ({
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
  };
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
  const { admin, session } = await authenticate.admin(request);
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
    } else if (intent === "add-rule") {
      const field = String(form.get("field") ?? "").trim();
      const operator = String(form.get("operator") ?? "eq") as any;
      const valueRaw = String(form.get("value") ?? "");
      const actionType = String(form.get("actionType") ?? "show") as any;
      const target = String(form.get("target") ?? "").trim();
      const name = String(form.get("name") ?? "New rule").trim() || "New rule";
      if (!field) throw new Error("Rule field is required.");
      let value: unknown = valueRaw;
      if (valueRaw === "true") value = true;
      else if (valueRaw === "false") value = false;
      else if (valueRaw !== "" && Number.isFinite(Number(valueRaw)))
        value = Number(valueRaw);
      const action: ProductRule["actions"][number] =
        actionType === "price_adjustment"
          ? {
              type: "price_adjustment",
              amount: Number(form.get("amount") ?? 0),
            }
          : ({ type: actionType, target } as ProductRule["actions"][number]);
      graph.rules.push({
        id: `rule-${Date.now().toString(36)}`,
        name,
        enabled: true,
        priority: graph.rules.length * 10,
        when: {
          kind: "group",
          operator: "AND",
          conditions: [{ kind: "condition", field, operator, value }],
        },
        actions: [action],
      });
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
      return Response.json({ ok: true, message: "Material saved." });
    } else if (intent === "publish") {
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
    return Response.json({ ok: true, message: "Draft saved.", qa: saved.qa });
  } catch (caught) {
    const error =
      caught instanceof Error ? caught.message : "Workspace action failed.";
    return Response.json({ ok: false, error }, { status: 400 });
  }
};

function nav(productId: string, active: Section) {
  return (
    <s-scroll-box overflow="auto" paddingBlock="small-200">
      <s-stack direction="inline" gap="small-100">
        {SECTIONS.map(([key, label]) => (
          <s-button
            key={key}
            href={`/app/products/${productId}?section=${key}`}
            variant={active === key ? "primary" : "tertiary"}
            tone="neutral"
          >
            {label}
          </s-button>
        ))}
      </s-stack>
    </s-scroll-box>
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

export default function ProductWorkspace() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>() as any;
  const graph = data.graph as ProductGraph;
  const components = flattenComponents(graph.components);
  const basePrice =
    graph.pricing.base.type === "literal" ? graph.pricing.base.value : 0;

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

      <s-section>
        <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="center">
          <s-stack direction="inline" gap="small-100" alignItems="center">
            <s-badge tone={data.qa.valid ? "success" : "warning"}>
              {data.qa.score}/100 health
            </s-badge>
            <s-badge>{countComponents(graph.components)} components</s-badge>
            <s-badge>{graph.attributes.length} options</s-badge>
            <s-badge>{graph.rules.length} rules</s-badge>
          </s-stack>
          <s-text color="subdued">
            Saved {new Date(data.draft.updatedAt).toLocaleString()}
          </s-text>
        </s-grid>
        {nav(data.product.id, data.section)}
      </s-section>

      {data.section === "overview" && (
        <>
          <s-section heading="Product overview">
            <s-grid gridTemplateColumns="repeat(4, minmax(0,1fr))" gap="base">
              <s-box padding="base" background="subdued" borderRadius="base">
                <s-grid gap="small-100">
                  <s-text color="subdued">Lifecycle</s-text>
                  <s-heading>Draft v{data.draft.versionNumber}</s-heading>
                  <s-badge
                    tone={data.product.activeVersionId ? "success" : "info"}
                  >
                    {data.product.activeVersionId
                      ? "Production live"
                      : "Not published"}
                  </s-badge>
                </s-grid>
              </s-box>
              <s-box padding="base" background="subdued" borderRadius="base">
                <s-grid gap="small-100">
                  <s-text color="subdued">Model</s-text>
                  <s-heading>
                    {graph.model.report?.meshes ?? graph.components.length}{" "}
                    parts
                  </s-heading>
                  <s-text color="subdued">
                    {graph.model.originalFilename ?? "No filename"}
                  </s-text>
                </s-grid>
              </s-box>
              <s-box padding="base" background="subdued" borderRadius="base">
                <s-grid gap="small-100">
                  <s-text color="subdued">Pricing</s-text>
                  <s-heading>
                    {new Intl.NumberFormat(undefined, {
                      style: "currency",
                      currency: graph.pricing.currency,
                    }).format(basePrice)}
                  </s-heading>
                  <s-text color="subdued">
                    {graph.pricing.rules.length} pricing rules
                  </s-text>
                </s-grid>
              </s-box>
              <s-box padding="base" background="subdued" borderRadius="base">
                <s-grid gap="small-100">
                  <s-text color="subdued">QA</s-text>
                  <s-heading>{data.qa.score}/100</s-heading>
                  <s-text color="subdued">
                    {data.qa.issues.length} findings
                  </s-text>
                </s-grid>
              </s-box>
            </s-grid>
          </s-section>
          <s-section heading="Product identity">
            <Form method="post">
              <input type="hidden" name="intent" value="update-overview" />
              <s-grid
                gridTemplateColumns="1fr 240px auto"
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
                  Save
                </s-button>
              </s-grid>
            </Form>
          </s-section>
        </>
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
                      ["Meshes", graph.model.report.meshes.toLocaleString()],
                      ["Triangles", graph.model.report.triangles.toLocaleString()],
                      [
                        "Vertices",
                        graph.model.report.vertices?.toLocaleString() ?? "—",
                      ],
                      ["Materials", graph.model.report.materials.toLocaleString()],
                      [
                        "Textures",
                        graph.model.report.textures?.toLocaleString() ?? "—",
                      ],
                      [
                        "Draw calls",
                        graph.model.report.drawCalls?.toLocaleString() ?? "—",
                      ],
                      ["Animations", graph.model.report.animations.toLocaleString()],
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
                    This model is linked, but it has not been analyzed yet. Open
                    3D Studio and publish once to persist its model-health report.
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
                  No model is linked to the product graph yet. Use 3D Studio to
                  upload a GLB, analyze it, and persist the report to this draft.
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
                    Suggestions are deterministic and review-only. Nothing here
                    mutates the draft until a merchant explicitly applies it.
                  </s-paragraph>
                </s-banner>
                {graph.model.report.suggestions?.length ? (
                  <s-grid gap="small-200">
                    {graph.model.report.suggestions.slice(0, 20).map((item) => (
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
                              item.confidence === "high" ? "success" : "info"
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
                    No structural or optimization suggestions were generated for
                    this model.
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
                <s-text-field name="category" label="Category" value="Custom" />
                <s-color-field name="swatch" label="Swatch" value="#808080" />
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
        <s-section heading="Product options">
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
              <s-select name="optionType" label="Type" value="buttons">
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
              <s-button type="submit" variant="primary">
                Add option
              </s-button>
            </s-grid>
          </Form>
          <s-box paddingBlockStart="base">
            <s-grid gap="small-200">
              {graph.attributes.map((option) => (
                <s-box
                  key={option.id}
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
                      <s-text type="strong">{option.label}</s-text>
                      <s-text color="subdued">{option.path}</s-text>
                    </s-grid>
                    <s-badge>{option.type}</s-badge>
                    <Form method="post">
                      <input
                        type="hidden"
                        name="intent"
                        value="delete-option"
                      />
                      <input type="hidden" name="optionId" value={option.id} />
                      <s-button
                        type="submit"
                        variant="tertiary"
                        tone="critical"
                      >
                        Remove
                      </s-button>
                    </Form>
                  </s-grid>
                </s-box>
              ))}
            </s-grid>
          </s-box>
        </s-section>
      )}

      {data.section === "rules" && (
        <s-section heading="Rule engine">
          <Form method="post">
            <input type="hidden" name="intent" value="add-rule" />
            <s-grid gap="base">
              <s-grid gridTemplateColumns="1fr 1fr" gap="base">
                <s-text-field
                  name="name"
                  label="Rule name"
                  placeholder="Large louvered roof needs support"
                />
                <s-text-field
                  name="field"
                  label="Field path"
                  placeholder="dimensions.width"
                />
              </s-grid>
              <s-grid
                gridTemplateColumns="160px 1fr 190px 1fr 160px"
                gap="base"
                alignItems="end"
              >
                <s-select name="operator" label="Operator" value="gt">
                  <s-option value="eq">=</s-option>
                  <s-option value="neq">≠</s-option>
                  <s-option value="gt">&gt;</s-option>
                  <s-option value="gte">≥</s-option>
                  <s-option value="lt">&lt;</s-option>
                  <s-option value="lte">≤</s-option>
                  <s-option value="truthy">Truthy</s-option>
                  <s-option value="falsy">Falsy</s-option>
                </s-select>
                <s-text-field name="value" label="Value" placeholder="4000" />
                <s-select name="actionType" label="Then" value="require">
                  <s-option value="show">Show</s-option>
                  <s-option value="hide">Hide</s-option>
                  <s-option value="enable">Enable</s-option>
                  <s-option value="disable">Disable</s-option>
                  <s-option value="require">Require</s-option>
                  <s-option value="price_adjustment">Add price</s-option>
                </s-select>
                <s-text-field
                  name="target"
                  label="Target"
                  placeholder="center-support"
                />
                <s-number-field name="amount" label="Price amount" value="0" />
              </s-grid>
              <s-button type="submit" variant="primary">
                Create rule
              </s-button>
            </s-grid>
          </Form>
          <s-box paddingBlockStart="base">
            <s-grid gap="small-200">
              {graph.rules.map((rule) => (
                <s-box
                  key={rule.id}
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
                      <s-text type="strong">{rule.name}</s-text>
                      <s-text color="subdued">
                        {rule.when.conditions.length} condition(s) ·{" "}
                        {rule.actions.length} action(s)
                      </s-text>
                    </s-grid>
                    <s-badge tone={rule.enabled ? "success" : "info"}>
                      {rule.enabled ? "Enabled" : "Disabled"}
                    </s-badge>
                    <Form method="post">
                      <input type="hidden" name="intent" value="delete-rule" />
                      <input type="hidden" name="ruleId" value={rule.id} />
                      <s-button
                        type="submit"
                        variant="tertiary"
                        tone="critical"
                      >
                        Remove
                      </s-button>
                    </Form>
                  </s-grid>
                </s-box>
              ))}
            </s-grid>
          </s-box>
        </s-section>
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
                Pricing expressions are stored as a safe AST (not eval strings),
                so dimensions, area, volume, lookup tables and AI-generated
                formulas can be validated before publish.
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
            <s-grid gridTemplateColumns="repeat(3,minmax(0,1fr))" gap="base">
              <s-box padding="base" background="subdued" borderRadius="base">
                <s-text color="subdued">Variant mappings</s-text>
                <s-heading>{graph.commerce.variantMappings.length}</s-heading>
              </s-box>
              <s-box padding="base" background="subdued" borderRadius="base">
                <s-text color="subdued">Markets</s-text>
                <s-heading>
                  {graph.commerce.marketAware ? "Ready" : "Off"}
                </s-heading>
              </s-box>
              <s-box padding="base" background="subdued" borderRadius="base">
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
              option select, completion, add-to-cart, checkout and purchase —
              keyed to configuration and product version rather than page views
              only.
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
                <s-paragraph>No graph integrity issues detected.</s-paragraph>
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
              <input type="hidden" name="intent" value="update-experience" />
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
                        <input type="hidden" name="intent" value="rollback" />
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
    </s-page>
  );
}
