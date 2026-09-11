import { useEffect, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";

function numberFromReport(report: unknown, key: string) {
  if (!report || typeof report !== "object") return null;
  const value = (report as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function ms(value: number) {
  return `${Math.round(value)} ms`;
}

function bytes(value: number) {
  if (!value) return "0 KB";
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / 1024 / 1024).toFixed(1)} MB`;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const startedAt = performance.now();
  const authStartedAt = performance.now();
  const { admin, session } = await authenticate.admin(request);
  const authMs = performance.now() - authStartedAt;

  const dbPromise = (async () => {
    const started = performance.now();
    const [products, models, savedConfigurations, materials] =
      await Promise.all([
        prisma.configuratorProduct.count({ where: { shop: session.shop } }),
        prisma.modelAsset.findMany({
          where: { configuratorProduct: { shop: session.shop } },
          select: {
            sizeBytes: true,
            status: true,
            report: true,
            isOriginal: true,
          },
          orderBy: { updatedAt: "desc" },
          take: 250,
        }),
        prisma.savedConfiguration.count({ where: { shop: session.shop } }),
        prisma.materialPreset.count({ where: { shop: session.shop } }),
      ]);
    return {
      ms: performance.now() - started,
      products,
      models,
      savedConfigurations,
      materials,
    };
  })();

  const shopifyPromise = (async () => {
    const started = performance.now();
    const response = await admin.graphql(
      `#graphql
        query Configure3DPerformanceProbe {
          shop { id name currencyCode }
        }
      `,
    );
    const payload = await response.json();
    return {
      ms: performance.now() - started,
      shopName: payload.data?.shop?.name ?? session.shop,
    };
  })();

  const [db, shopify] = await Promise.all([dbPromise, shopifyPromise]);
  const knownBytes = db.models.reduce(
    (sum, model) => sum + (model.sizeBytes ?? 0),
    0,
  );
  const originalBytes = db.models
    .filter((model) => model.isOriginal)
    .reduce((sum, model) => sum + (model.sizeBytes ?? 0), 0);
  const largestBytes = db.models.reduce(
    (largest, model) => Math.max(largest, model.sizeBytes ?? 0),
    0,
  );
  const maxTriangles = db.models.reduce(
    (largest, model) =>
      Math.max(largest, numberFromReport(model.report, "triangles") ?? 0),
    0,
  );
  const heavyModels = db.models.filter(
    (model) =>
      (model.sizeBytes ?? 0) > 15 * 1024 * 1024 ||
      (numberFromReport(model.report, "triangles") ?? 0) > 500_000,
  ).length;
  const readyModels = db.models.filter(
    (model) => model.status === "READY",
  ).length;
  const totalMs = performance.now() - startedAt;

  const recommendations = [
    ...(shopify.ms > 500
      ? [
          "Shopify Admin API round-trip is above 500 ms. Keep route loaders lightweight and avoid duplicate Shopify queries.",
        ]
      : []),
    ...(db.ms > 250
      ? [
          "Database aggregate probe is above 250 ms. Review indexes and keep list routes on narrow selects.",
        ]
      : []),
    ...(heavyModels > 0
      ? [
          `${heavyModels} model${heavyModels === 1 ? "" : "s"} exceed the preferred storefront payload/geometry budget.`,
        ]
      : []),
    ...(largestBytes > 5 * 1024 * 1024
      ? [
          "At least one source model is above the ideal 5 MB mobile target. Generate an optimized derivative before runtime delivery.",
        ]
      : []),
  ];

  return {
    server: {
      totalMs,
      authMs,
      dbMs: db.ms,
      shopifyMs: shopify.ms,
    },
    store: {
      name: shopify.shopName,
      products: db.products,
      materials: db.materials,
      savedConfigurations: db.savedConfigurations,
    },
    models: {
      count: db.models.length,
      ready: readyModels,
      heavy: heavyModels,
      knownBytes,
      originalBytes,
      largestBytes,
      maxTriangles,
    },
    recommendations,
  };
};

type BrowserMetrics = {
  navigationMs: number | null;
  resourceCount: number;
  transferredBytes: number;
  decodedBytes: number;
  threePreviewMs: number | null;
  threePreviewBytes: number | null;
};

export default function PerformancePage() {
  const data = useLoaderData<typeof loader>();
  const [browser, setBrowser] = useState<BrowserMetrics | null>(null);

  useEffect(() => {
    const resources = performance.getEntriesByType(
      "resource",
    ) as PerformanceResourceTiming[];
    const appResources = resources.filter((entry) => {
      try {
        return new URL(entry.name).origin === window.location.origin;
      } catch {
        return false;
      }
    });
    const navigation = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    const threePreview = appResources.find((entry) =>
      entry.name.includes("ThreePreview"),
    );
    setBrowser({
      navigationMs: navigation
        ? navigation.loadEventEnd || navigation.duration
        : null,
      resourceCount: appResources.length,
      transferredBytes: appResources.reduce(
        (sum, entry) => sum + (entry.transferSize || 0),
        0,
      ),
      decodedBytes: appResources.reduce(
        (sum, entry) => sum + (entry.decodedBodySize || 0),
        0,
      ),
      threePreviewMs: threePreview?.duration ?? null,
      threePreviewBytes: threePreview?.transferSize ?? null,
    });
  }, []);

  const serverTone =
    data.server.totalMs < 500
      ? "is-success"
      : data.server.totalMs < 1000
        ? "is-warning"
        : "is-danger";

  return (
    <s-page heading="Performance" inlineSize="large">
      <s-button slot="secondary-actions" href="/app" variant="tertiary">
        Open Studio
      </s-button>
      <div className="c3d-resource-page">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">
              Performance control plane
            </div>
            <h2>Shopify app performance</h2>
            <p>
              Live server, Shopify API, database, browser, and 3D asset signals
              from this installation.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className={`c3d-resource-pill ${serverTone}`}>
              Server {ms(data.server.totalMs)}
            </span>
            <span className="c3d-resource-pill is-info">{data.store.name}</span>
          </div>
        </header>

        <div className="c3d-resource-kpis">
          <div className="c3d-resource-kpi">
            <span>Loader total</span>
            <strong>{ms(data.server.totalMs)}</strong>
            <small>Server-side request work</small>
          </div>
          <div className="c3d-resource-kpi">
            <span>Shopify API</span>
            <strong>{ms(data.server.shopifyMs)}</strong>
            <small>Live Admin GraphQL probe</small>
          </div>
          <div className="c3d-resource-kpi">
            <span>Database</span>
            <strong>{ms(data.server.dbMs)}</strong>
            <small>Parallel Prisma aggregate probe</small>
          </div>
          <div className="c3d-resource-kpi">
            <span>Authentication</span>
            <strong>{ms(data.server.authMs)}</strong>
            <small>Embedded app session validation</small>
          </div>
        </div>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Browser</div>
              <h3>Current session transfer</h3>
              <p>Resource Timing API data for this embedded app frame.</p>
            </div>
          </div>
          <div className="c3d-performance-grid">
            <div>
              <span>Page navigation</span>
              <strong>
                {browser?.navigationMs
                  ? ms(browser.navigationMs)
                  : "SPA session"}
              </strong>
              <small>Full document navigation timing</small>
            </div>
            <div>
              <span>App resources</span>
              <strong>{browser?.resourceCount ?? "—"}</strong>
              <small>Same-origin resources observed</small>
            </div>
            <div>
              <span>Transferred</span>
              <strong>{browser ? bytes(browser.transferredBytes) : "—"}</strong>
              <small>Compressed network bytes</small>
            </div>
            <div>
              <span>Decoded</span>
              <strong>{browser ? bytes(browser.decodedBytes) : "—"}</strong>
              <small>Decoded resource body size</small>
            </div>
            <div>
              <span>3D chunk load</span>
              <strong>
                {browser?.threePreviewMs
                  ? ms(browser.threePreviewMs)
                  : "Not loaded"}
              </strong>
              <small>Lazy ThreePreview bundle duration</small>
            </div>
            <div>
              <span>3D chunk transfer</span>
              <strong>
                {browser?.threePreviewBytes
                  ? bytes(browser.threePreviewBytes)
                  : "Not loaded"}
              </strong>
              <small>Network transfer for viewer code</small>
            </div>
          </div>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">3D payload</div>
              <h3>Model delivery health</h3>
              <p>
                Stored source payload and geometry signals from ModelAsset
                reports.
              </p>
            </div>
          </div>
          <div className="c3d-performance-grid">
            <div>
              <span>Model assets</span>
              <strong>{data.models.count}</strong>
              <small>{data.models.ready} ready</small>
            </div>
            <div>
              <span>Known payload</span>
              <strong>{bytes(data.models.knownBytes)}</strong>
              <small>Across persisted asset records</small>
            </div>
            <div>
              <span>Original payload</span>
              <strong>{bytes(data.models.originalBytes)}</strong>
              <small>Preserved source files</small>
            </div>
            <div>
              <span>Largest model</span>
              <strong>{bytes(data.models.largestBytes)}</strong>
              <small>Ideal runtime target &lt; 5 MB</small>
            </div>
            <div>
              <span>Peak geometry</span>
              <strong>
                {data.models.maxTriangles
                  ? `${Math.round(data.models.maxTriangles / 1000)}k`
                  : "—"}
              </strong>
              <small>Triangles in largest analyzed scene</small>
            </div>
            <div>
              <span>Heavy models</span>
              <strong>{data.models.heavy}</strong>
              <small>&gt;15 MB or &gt;500k triangles</small>
            </div>
          </div>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Optimization</div>
              <h3>Recommendations</h3>
              <p>
                Deterministic recommendations based on current installation
                metrics.
              </p>
            </div>
          </div>
          {data.recommendations.length ? (
            <div className="c3d-performance-recommendations">
              {data.recommendations.map((recommendation) => (
                <div key={recommendation}>
                  <span>!</span>
                  <p>{recommendation}</p>
                </div>
              ))}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>Performance signals are healthy</strong>
              <span>
                Current Shopify, database, and model thresholds are within the
                preferred range.
              </span>
            </div>
          )}
        </section>
      </div>
    </s-page>
  );
}
