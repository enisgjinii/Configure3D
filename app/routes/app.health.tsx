import type {
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { Link, useLoaderData } from "react-router";
import {
  productGraphSchema,
  runQa,
  type ProductGraph,
} from "@configure3d/core";
import { loadClientRouteData } from "../lib/client-route-cache";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { HelpLabel } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import { loadAdminRouteData } from "../lib/admin-route-cache.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cached = await loadAdminRouteData(
    session.shop,
    "health",
    () =>
      prisma.configuratorProduct.findMany({
        where: { shop: session.shop },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          title: true,
          activeVersionId: true,
          versions: {
            where: { stage: "DRAFT" },
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { versionNumber: true, graph: true },
          },
          activeVersion: { select: { versionNumber: true, graph: true } },
        },
      }),
    30_000,
  );
  const products = cached.value;

  const health = products.map((product) => {
    const source = product.versions[0] ?? product.activeVersion;
    if (!source)
      return {
        id: product.id,
        title: product.title,
        versionNumber: null,
        score: 0,
        valid: false,
        errors: 1,
        warnings: 0,
        live: Boolean(product.activeVersionId),
      };
    const parsed = productGraphSchema.safeParse(source.graph);
    if (!parsed.success)
      return {
        id: product.id,
        title: product.title,
        versionNumber: source.versionNumber,
        score: 0,
        valid: false,
        errors: 1,
        warnings: 0,
        live: Boolean(product.activeVersionId),
      };
    const qa = runQa(parsed.data as ProductGraph);
    return {
      id: product.id,
      title: product.title,
      versionNumber: source.versionNumber,
      score: qa.score,
      valid: qa.valid,
      errors: qa.issues.filter((issue) => issue.severity === "error").length,
      warnings: qa.issues.filter((issue) => issue.severity === "warning")
        .length,
      live: Boolean(product.activeVersionId),
    };
  });
  const average = health.length
    ? Math.round(
        health.reduce((sum, item) => sum + item.score, 0) / health.length,
      )
    : 0;
  return {
    health,
    average,
    publishable: health.filter((item) => item.valid).length,
    blocked: health.filter((item) => !item.valid).length,
  };
};

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("health", () => serverLoader(), 15000, 90000);

export default function Health() {
  const data = useLoaderData<typeof loader>();
  return (
    <s-page heading="Health" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-standard">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Automated QA</div>
            <h2>Configurator health</h2>
            <p>
              Fresh validation of persisted product graphs, pricing references,
              models, materials, and rules.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span
              className={`c3d-resource-pill ${data.blocked ? "is-warning" : "is-success"}`}
            >
              {data.blocked
                ? `${data.blocked} need attention`
                : "All publishable"}
            </span>
          </div>
        </header>
        <div className="c3d-resource-kpis">
          <div className="c3d-resource-kpi">
            <HelpLabel help="Average deterministic QA score across current configurator graphs. It is not an AI confidence score.">
              Average health
            </HelpLabel>
            <strong>{data.average}/100</strong>
            <small>Across configurator products</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Products with no blocking QA errors. Warnings can still exist and should be reviewed.">
              Publishable
            </HelpLabel>
            <strong>{data.publishable}</strong>
            <small>No blocking QA errors</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Products with at least one blocking QA issue that should be fixed before publishing.">
              Needs attention
            </HelpLabel>
            <strong>{data.blocked}</strong>
            <small>Has blocking QA errors</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Number of persisted product graphs validated during this health request.">
              Checked products
            </HelpLabel>
            <strong>{data.health.length}</strong>
            <small>Validated from current graph</small>
          </div>
        </div>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">QA matrix</div>
              <h3>Product health</h3>
              <p>
                Open a product’s Health section for actionable findings and
                fixes.
              </p>
            </div>
          </div>
          {data.health.length ? (
            <div className="c3d-health-grid">
              {data.health.map((item) => (
                <div className="c3d-health-card" key={item.id}>
                  <div className="c3d-health-card-head">
                    <div>
                      <strong>{item.title}</strong>
                      <small>
                        {item.versionNumber
                          ? `v${item.versionNumber}`
                          : "No version"}{" "}
                        · {item.live ? "Production live" : "Draft only"}
                      </small>
                    </div>
                    <span
                      className={`c3d-resource-pill ${item.valid ? "is-success" : "is-danger"}`}
                    >
                      {item.valid ? "Publishable" : "Blocked"}
                    </span>
                  </div>
                  <div className="c3d-health-score">{item.score}/100</div>
                  <div className="c3d-health-meta">
                    <span>{item.errors} errors</span>
                    <span>{item.warnings} warnings</span>
                  </div>
                  <Link
                    to={`/app/products/${item.id}?section=health`}
                    prefetch="intent"
                  >
                    Review health →
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>No product graphs to validate</strong>
              <span>Create a configurator product in Studio first.</span>
            </div>
          )}
        </section>
        <NextStepCard
          title={
            data.blocked
              ? "Resolve blocking QA issues before publishing"
              : "Health is clear — verify storefront performance next"
          }
          description={
            data.blocked
              ? "Open the blocked products and fix model, pricing, rules, or reference errors. Configure3D will not silently auto-correct production data."
              : "With graphs publishable, the next risk is customer-side model weight and rendering performance."
          }
          href={
            data.blocked && data.health.find((item) => !item.valid)
              ? `/app/products/${data.health.find((item) => !item.valid)!.id}?section=health`
              : "/app/performance"
          }
          action={
            data.blocked ? "Review first blocked product" : "Open performance"
          }
        />
      </div>
    </s-page>
  );
}
