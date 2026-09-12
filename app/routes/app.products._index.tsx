import type {
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { Link, useLoaderData } from "react-router";
import { loadClientRouteData } from "../lib/client-route-cache";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { loadAdminRouteData } from "../lib/admin-route-cache.server";

function qaScore(report: unknown) {
  if (!report || typeof report !== "object") return null;
  const value = (report as { score?: unknown }).score;
  return typeof value === "number" ? value : null;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cached = await loadAdminRouteData(
    session.shop,
    "products",
    () =>
      prisma.configuratorProduct.findMany({
        where: { shop: session.shop },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          title: true,
          shopifyHandle: true,
          activeVersionId: true,
          updatedAt: true,
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: {
              versionNumber: true,
              stage: true,
              qaReport: true,
            },
          },
          _count: {
            select: {
              versions: true,
              modelAssets: true,
              savedConfigs: true,
            },
          },
        },
      }),
    60_000,
  );
  const products = cached.value;

  return {
    products: products.map((product) => ({
      ...product,
      updatedAt: product.updatedAt.toISOString(),
      latestVersion: product.versions[0] ?? null,
      qaScore: qaScore(product.versions[0]?.qaReport),
      versions: undefined,
    })),
    liveCount: products.filter((product) => Boolean(product.activeVersionId))
      .length,
    modelCount: products.reduce(
      (sum, product) => sum + product._count.modelAssets,
      0,
    ),
    savedCount: products.reduce(
      (sum, product) => sum + product._count.savedConfigs,
      0,
    ),
  };
};

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("products", () => serverLoader(), 20000, 120000);

export default function ProductsIndex() {
  const data = useLoaderData<typeof loader>();
  return (
    <s-page heading="Products" inlineSize="large">
      <s-button slot="primary-action" href="/app" variant="primary">
        Open Studio
      </s-button>
      <div className="c3d-resource-page c3d-layout-standard">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Product graph</div>
            <h2>Configurator products</h2>
            <p>
              Products that already have a Configure3D workspace and version
              history.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-success">
              {data.liveCount} live
            </span>
            <span className="c3d-resource-pill">
              {data.products.length} total
            </span>
          </div>
        </header>

        <div className="c3d-resource-kpis">
          <div className="c3d-resource-kpi">
            <span>Configurator products</span>
            <strong>{data.products.length}</strong>
            <small>Persisted product graphs</small>
          </div>
          <div className="c3d-resource-kpi">
            <span>Production live</span>
            <strong>{data.liveCount}</strong>
            <small>Active published versions</small>
          </div>
          <div className="c3d-resource-kpi">
            <span>Model assets</span>
            <strong>{data.modelCount}</strong>
            <small>Original + linked assets</small>
          </div>
          <div className="c3d-resource-kpi">
            <span>Saved configurations</span>
            <strong>{data.savedCount}</strong>
            <small>Customer/share states</small>
          </div>
        </div>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Workspace</div>
              <h3>All products</h3>
              <p>
                Open a product to manage its graph, rules, pricing, QA, and
                versions.
              </p>
            </div>
          </div>
          {data.products.length ? (
            <div className="c3d-resource-list">
              {data.products.map((product) => (
                <Link
                  className="c3d-resource-row"
                  to={`/app/products/${product.id}`}
                  prefetch="intent"
                  key={product.id}
                >
                  <span className="c3d-resource-row-main">
                    <strong>{product.title}</strong>
                    <small>
                      {product.shopifyHandle
                        ? `/${product.shopifyHandle}`
                        : "Shopify product linked"}
                    </small>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Status</small>
                    <span>
                      {product.activeVersionId ? "Production" : "Draft only"}
                    </span>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Version</small>
                    <span>
                      {product.latestVersion
                        ? `v${product.latestVersion.versionNumber}`
                        : "—"}
                    </span>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Health</small>
                    <span>
                      {product.qaScore === null
                        ? "Pending"
                        : `${product.qaScore}/100`}
                    </span>
                  </span>
                  <span className="c3d-resource-arrow">→</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>No configurator products yet</strong>
              <span>
                Open Studio, choose a Shopify product, attach a model, and
                publish the first draft.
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
