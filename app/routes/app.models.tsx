import type { LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const assets = await prisma.modelAsset.findMany({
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
  });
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
            <span>Model assets</span>
            <strong>{data.assets.length}</strong>
            <small>Persisted model records</small>
          </div>
          <div className="c3d-resource-kpi">
            <span>Original sources</span>
            <strong>{data.originalCount}</strong>
            <small>Preserved upload sources</small>
          </div>
          <div className="c3d-resource-kpi">
            <span>Total stored size</span>
            <strong>{fileSize(data.totalBytes)}</strong>
            <small>Known source payloads</small>
          </div>
          <div className="c3d-resource-kpi">
            <span>Ready</span>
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
      </div>
    </s-page>
  );
}
