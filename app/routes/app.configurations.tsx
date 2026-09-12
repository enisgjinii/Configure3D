import type {
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { Link, useLoaderData } from "react-router";
import { loadClientRouteData } from "../lib/client-route-cache";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { loadAdminRouteData } from "../lib/admin-route-cache.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cached = await loadAdminRouteData(
    session.shop,
    "configurations",
    () =>
      prisma.savedConfiguration.findMany({
        where: { shop: session.shop },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          publicId: true,
          createdAt: true,
          updatedAt: true,
          expiresAt: true,
          pricing: true,
          configuratorProduct: { select: { id: true, title: true } },
          version: { select: { versionNumber: true, stage: true } },
        },
      }),
    60_000,
  );
  const configurations = cached.value;
  return {
    configurations: configurations.map((item) => ({
      ...item,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
      expiresAt: item.expiresAt?.toISOString() ?? null,
    })),
  };
};

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("configurations", () => serverLoader(), 30_000, 180_000);

export default function Configurations() {
  const data = useLoaderData<typeof loader>();
  return (
    <s-page heading="Configurations" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-standard">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Save & share</div>
            <h2>Saved configurations</h2>
            <p>
              Persistent customer or merchant states tied to an exact product
              version.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-info">
              {data.configurations.length} saved
            </span>
          </div>
        </header>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Recent</div>
              <h3>Configuration history</h3>
              <p>
                Each entry keeps its product and version reference for
                reproducible pricing and output.
              </p>
            </div>
          </div>
          {data.configurations.length ? (
            <div className="c3d-resource-list">
              {data.configurations.map((item) => (
                <Link
                  className="c3d-resource-row c3d-config-row"
                  to={`/app/products/${item.configuratorProduct.id}`}
                  prefetch="intent"
                  key={item.id}
                >
                  <span className="c3d-resource-row-main">
                    <strong>{item.configuratorProduct.title}</strong>
                    <small>/{item.publicId}</small>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Version</small>
                    <span>
                      v{item.version.versionNumber} · {item.version.stage}
                    </span>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Created</small>
                    <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Expiry</small>
                    <span>
                      {item.expiresAt
                        ? new Date(item.expiresAt).toLocaleDateString()
                        : "No expiry"}
                    </span>
                  </span>
                  <span className="c3d-resource-arrow">→</span>
                </Link>
              ))}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>No saved configurations yet</strong>
              <span>
                Saved/shareable states will appear here as the save/share
                workflow is used.
              </span>
            </div>
          )}
        </section>
      </div>
    </s-page>
  );
}
