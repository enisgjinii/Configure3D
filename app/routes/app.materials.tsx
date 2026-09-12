import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import { HelpTip } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import {
  invalidateAdminRouteData,
  loadAdminRouteData,
} from "../lib/admin-route-cache.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cached = await loadAdminRouteData(
    session.shop,
    "materials",
    () =>
      prisma.materialPreset.findMany({
        where: { shop: session.shop },
        orderBy: [{ category: "asc" }, { name: "asc" }],
        take: 300,
      }),
    20_000,
  );
  const materials = cached.value;
  return {
    materials: materials.map((material) => ({
      id: material.id,
      name: material.name,
      category: material.category,
      kind: material.kind,
      swatch: material.swatch,
      updatedAt: material.updatedAt.toISOString(),
    })),
    categoryCount: new Set(materials.map((material) => material.category)).size,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await requireTeamPermission(session, "design");
  const form = await request.formData();
  const name = String(form.get("name") ?? "").trim();
  const category = String(form.get("category") ?? "Custom").trim() || "Custom";
  const swatch = String(form.get("swatch") ?? "#808080").trim() || "#808080";
  if (!name)
    return Response.json(
      { ok: false, error: "Material name is required." },
      { status: 400 },
    );

  const material = await prisma.materialPreset.upsert({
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
  await prisma.auditLog.create({
    data: {
      shop: session.shop,
      actor: session.shop,
      action: "material.saved",
      entityType: "MaterialPreset",
      entityId: material.id,
      after: { name, category, swatch },
    },
  });
  invalidateAdminRouteData(session.shop);
  return Response.json({ ok: true, message: `${name} saved.` });
};

export default function Materials() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>() as
    { ok: boolean; message?: string; error?: string } | undefined;
  return (
    <s-page heading="Materials" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-wide">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Reusable library</div>
            <h2>
              Material library{" "}
              <HelpTip label="Reusable materials">
                Material presets are merchant-owned reusable definitions.
                Product graphs reference them instead of duplicating the same
                finish configuration repeatedly.
              </HelpTip>
            </h2>
            <p>
              Create finishes once and reuse them across configurable products.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill">
              {data.categoryCount} categories
            </span>
            <span className="c3d-resource-pill is-info">
              {data.materials.length} materials
            </span>
          </div>
        </header>
        {actionData && (
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>
              {actionData.ok ? actionData.message : actionData.error}
            </s-paragraph>
          </s-banner>
        )}
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Create</div>
              <h3>
                Add material{" "}
                <HelpTip label="PBR material preset">
                  The current quick-create form stores a PBR base color,
                  roughness, and metalness. Rich texture-map editing is a
                  planned expansion.
                </HelpTip>
              </h3>
              <p>
                Start with a PBR base color; texture maps and richer definitions
                remain stored in the material model.
              </p>
            </div>
          </div>
          <Form method="post" className="c3d-material-form">
            <s-text-field
              name="name"
              label="Material name"
              placeholder="Anthracite RAL 7016"
            />
            <s-text-field name="category" label="Category" value="Custom" />
            <s-color-field name="swatch" label="Swatch" value="#808080" />
            <s-button type="submit" variant="primary">
              Save material
            </s-button>
          </Form>
        </section>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Library</div>
              <h3>Available materials</h3>
              <p>Shared presets available to product workspaces.</p>
            </div>
          </div>
          {data.materials.length ? (
            <div className="c3d-material-grid">
              {data.materials.map((material) => (
                <div className="c3d-material-card" key={material.id}>
                  <div className="c3d-material-card-head">
                    <span
                      className="c3d-material-swatch"
                      style={{ background: material.swatch ?? "#d9dadd" }}
                    />
                    <span className="c3d-material-card-copy">
                      <strong>{material.name}</strong>
                      <small>
                        {material.category} · {material.kind}
                      </small>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>No reusable materials yet</strong>
              <span>
                Create the first material above. It will be available to product
                workspaces.
              </span>
            </div>
          )}
        </section>
        <NextStepCard
          title="Build reusable finishes before duplicating product setup"
          description="A clean material library makes future templates, AI suggestions, production mapping, and cross-product consistency much easier."
          href="/app/products"
          action="Use materials in products"
          secondaryHref="/app/roadmap"
          secondaryAction="See material roadmap"
        />
      </div>
    </s-page>
  );
}
