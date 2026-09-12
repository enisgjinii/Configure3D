import type {
  ActionFunctionArgs,
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import {
  applyConfiguratorTemplate,
  CONFIGURATOR_TEMPLATES,
  productGraphSchema,
  type ProductGraph,
} from "@configure3d/core";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import {
  getConfiguratorProductForShop,
  latestDraft,
  saveDraftGraph,
} from "../domain/product-graph/repository.server";
import {
  invalidateAdminRouteData,
  loadAdminRouteData,
} from "../lib/admin-route-cache.server";
import { loadClientRouteData } from "../lib/client-route-cache";
import { NextStepCard } from "../components/NextStepCard";
import { dispatchDeveloperWebhook } from "../saas/developer-platform.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cached = await loadAdminRouteData(
    session.shop,
    "templates-products",
    () =>
      prisma.configuratorProduct.findMany({
        where: { shop: session.shop },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          title: true,
          activeVersionId: true,
        },
      }),
    30_000,
  );
  return {
    products: cached.value,
    templates: CONFIGURATOR_TEMPLATES,
  };
};

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("templates", () => serverLoader(), 20_000, 120_000);

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await requireTeamPermission(session, "design");
  const form = await request.formData();
  const productId = String(form.get("productId") ?? "");
  const templateId = String(form.get("templateId") ?? "");
  if (!productId || !templateId) {
    return Response.json(
      { ok: false, error: "Choose a product and template." },
      { status: 400 },
    );
  }
  try {
    const product = await getConfiguratorProductForShop(
      productId,
      session.shop,
    );
    if (!product) throw new Error("Configurator product not found.");
    const source =
      latestDraft(product) ?? product.activeVersion ?? product.versions[0];
    if (!source) throw new Error("This product has no Product Graph yet.");
    const graph = productGraphSchema.parse(source.graph) as ProductGraph;
    const result = applyConfiguratorTemplate(graph, templateId);
    if (!result.added.length) {
      return Response.json({
        ok: true,
        message: `${result.template.name} is already represented by this product. No existing choices were overwritten.`,
      });
    }
    await saveDraftGraph({
      productId,
      shop: session.shop,
      graph: result.graph,
      actor: session.shop,
      summary: `Applied ${result.template.name} template (${result.added.length} customer choices)`,
    });
    invalidateAdminRouteData(session.shop);
    await dispatchDeveloperWebhook({
      shop: session.shop,
      eventType: "template.applied",
      payload: {
        productId,
        templateId: result.template.id,
        templateName: result.template.name,
        addedChoices: result.added,
        skippedChoices: result.skipped,
      },
    });
    return Response.json({
      ok: true,
      message: `${result.template.name} added ${result.added.length} customer choice${result.added.length === 1 ? "" : "s"}. ${result.skipped.length ? `${result.skipped.length} matching existing choice${result.skipped.length === 1 ? " was" : "s were"} left untouched.` : "Existing model, rules, pricing, and commerce mappings were left untouched."}`,
    });
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "Template application failed.",
      },
      { status: 400 },
    );
  }
};

export default function TemplatesPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData() as
    { ok: boolean; message?: string; error?: string } | undefined;
  return (
    <s-page heading="Templates" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-wide">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Reusable starting points</div>
            <h2>Start faster without giving up control</h2>
            <p>
              Apply safe customer-choice scaffolding for common product types.
              Templates are additive only: they never replace your model, rules,
              pricing, Shopify mappings, or personalization artwork.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-info">
              {data.templates.length} templates
            </span>
            <span className="c3d-resource-pill">Review before publish</span>
          </div>
        </header>

        {actionData && (
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>{actionData.message ?? actionData.error}</s-paragraph>
          </s-banner>
        )}

        <div className="c3d-template-grid">
          {data.templates.map((template) => (
            <article
              className="c3d-resource-card c3d-template-card"
              key={template.id}
            >
              <div className="c3d-resource-card-head">
                <div>
                  <div className="c3d-resource-eyebrow">
                    {template.category}
                  </div>
                  <h3>{template.name}</h3>
                </div>
                <span className="c3d-resource-pill">
                  {template.options.length} choices
                </span>
              </div>
              <div className="c3d-resource-card-body c3d-template-body">
                <p>{template.description}</p>
                <small className="c3d-template-best-for">
                  Best for: {template.bestFor}
                </small>
                <div className="c3d-template-options">
                  {template.options.map((option) => (
                    <span key={option.key}>
                      <strong>{option.label}</strong>
                      <small>{option.type.replaceAll("_", " ")}</small>
                    </span>
                  ))}
                </div>
              </div>
              {data.products.length ? (
                <Form
                  method="post"
                  className="c3d-resource-card-footer c3d-template-apply"
                >
                  <input type="hidden" name="templateId" value={template.id} />
                  <label>
                    <span>Apply to product</span>
                    <select name="productId" required defaultValue="">
                      <option value="" disabled>
                        Choose product…
                      </option>
                      {data.products.map((product) => (
                        <option value={product.id} key={product.id}>
                          {product.title}
                          {product.activeVersionId ? " · live" : " · draft"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <s-button type="submit" variant="primary">
                    Apply template
                  </s-button>
                </Form>
              ) : (
                <div className="c3d-resource-card-footer c3d-resource-empty c3d-template-empty-footer">
                  <strong>Create a configurator product first</strong>
                  <span>
                    Templates apply to an existing versioned Product Graph.
                  </span>
                </div>
              )}
            </article>
          ))}
        </div>

        <NextStepCard
          title="Review the generated choices before adding business logic"
          description="Templates intentionally stop at safe scaffolding. Open the product to connect real parts, finishes, rules, pricing, personalization, and Shopify variants."
          href="/app/products"
          action="Review products"
          secondaryHref="/app/roadmap"
          secondaryAction="See platform roadmap"
        />
      </div>
    </s-page>
  );
}
