import type {
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { Link, useLoaderData } from "react-router";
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
    "models",
    () =>
      prisma.modelAsset.findMany({
        where: { configuratorProduct: { shop: session.shop } },
        orderBy: { updatedAt: "desc" },
        take: 150,
        select: {
          id: true,
          originalFilename: true,
          sourceUrl: true,
          sizeBytes: true,
          status: true,
          isOriginal: true,
          updatedAt: true,
          configuratorProduct: { select: { id: true, title: true } },
        },
      }),
    60_000,
  );
  const assets = cached.value;
  return {
    assets: assets.map((asset) => ({
      ...asset,
      updatedAt: asset.updatedAt.toISOString(),
    })),
    totalBytes: assets.reduce((sum, asset) => sum + (asset.sizeBytes ?? 0), 0),
    originalCount: assets.filter((asset) => asset.isOriginal).length,
  };
};

function fileSize(bytes: number | null) {
  if (!bytes) return "—";
  const mb = bytes / 1024 / 1024;
  return mb < 0.1 ? `${Math.round(bytes / 1024)} KB` : `${mb.toFixed(1)} MB`;
}

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("models", () => serverLoader(), 30000, 120000);

export default function Models() {
  const data = useLoaderData<typeof loader>();
  return (
    <s-page heading="Models" inlineSize="large">
      <s-button slot="primary-action" href="/app" variant="primary">
        Open Studio
      </s-button>
      <div className="c3d-resource-page">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">3D assets</div>
            <h2>Model library</h2>
            <p>
              Source models and persisted analysis assets linked to configurator
              products.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-info">
              {data.assets.length} assets
            </span>
            <span className="c3d-resource-pill">
              {data.originalCount} originals
            </span>
          </div>
        </header>
        <div className="c3d-resource-kpis">
          <div className="c3d-resource-kpi">
            <HelpLabel help="Persisted model asset records associated with Configure3D products, including preserved originals and future optimized derivatives.">
              Model assets
            </HelpLabel>
            <strong>{data.assets.length}</strong>
            <small>Persisted model records</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Original merchant uploads are preserved so optimization never destroys or replaces the source model.">
              Original sources
            </HelpLabel>
            <strong>{data.originalCount}</strong>
            <small>Preserved upload sources</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Known source bytes across the current model library. This is storage visibility, not storefront transfer per page.">
              Total stored size
            </HelpLabel>
            <strong>{fileSize(data.totalBytes)}</strong>
            <small>Known source payloads</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Assets whose Shopify/model processing status is ready for use by Configure3D.">
              Ready
            </HelpLabel>
            <strong>
              {data.assets.filter((asset) => asset.status === "READY").length}
            </strong>
            <small>Assets available to runtime</small>
          </div>
        </div>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Assets</div>
              <h3>All models</h3>
              <p>
                Open the linked product workspace to inspect model health and
                suggestions.
              </p>
            </div>
          </div>
          {data.assets.length ? (
            <div className="c3d-resource-list">
              {data.assets.map((asset) => (
                <Link
                  className="c3d-resource-row"
                  to={`/app/products/${asset.configuratorProduct.id}?section=3d`}
                  prefetch="intent"
                  key={asset.id}
                >
                  <span className="c3d-resource-row-main">
                    <strong>{asset.originalFilename}</strong>
                    <small>{asset.configuratorProduct.title}</small>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Status</small>
                    <span>{asset.status}</span>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Size</small>
                    <span>{fileSize(asset.sizeBytes)}</span>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Source</small>
                    <span>{asset.isOriginal ? "Original" : "Derived"}</span>
                  </span>
                  <span className="c3d-resource-arrow">→</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>No model assets yet</strong>
              <span>
                Upload a GLB from Studio to create the first model asset and
                health report.
              </span>
              <s-button href="/app" variant="primary">
                Open Studio
              </s-button>
            </div>
          )}
        </section>
        <NextStepCard
          title="Keep originals, optimize what shoppers receive"
          description="The next model-system milestone is derivative generation: compressed geometry, resized textures, quality tiers, and an optimization report while preserving the original upload."
          href="/app/performance"
          action="Review model budgets"
          secondaryHref="/app/roadmap"
          secondaryAction="See optimizer plan"
        />
      </div>
    </s-page>
  );
}
