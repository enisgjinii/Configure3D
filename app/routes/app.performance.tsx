import { useEffect, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { data, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { PERFORMANCE_BUDGETS } from "../performance-budgets";
import { HelpLabel } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";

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
    ...(shopify.ms > PERFORMANCE_BUDGETS.shopifyApiMs
      ? [
          "Shopify Admin API round-trip is above 500 ms. Keep route loaders lightweight and avoid duplicate Shopify queries.",
        ]
      : []),
    ...(db.ms > PERFORMANCE_BUDGETS.databaseMs
      ? [
          "Database aggregate probe is above 250 ms. Review indexes and keep list routes on narrow selects.",
        ]
      : []),
    ...(heavyModels > 0
      ? [
          `${heavyModels} model${heavyModels === 1 ? "" : "s"} exceed the preferred storefront payload/geometry budget.`,
        ]
      : []),
    ...(largestBytes > PERFORMANCE_BUDGETS.modelIdealBytes
      ? [
          "At least one source model is above the ideal 5 MB mobile target. Generate an optimized derivative before runtime delivery.",
        ]
      : []),
  ];

  return data(
    {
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
    },
    {
      headers: {
        "Server-Timing": `auth;dur=${authMs.toFixed(1)}, shopify;dur=${shopify.ms.toFixed(1)}, db;dur=${db.ms.toFixed(1)}, loader;dur=${totalMs.toFixed(1)}`,
      },
    },
  );
};

type BrowserMetrics = {
  navigationMs: number | null;
  resourceCount: number;
  transferredBytes: number;
  decodedBytes: number;
  threePreviewMs: number | null;
  threePreviewBytes: number | null;
  spaLastMs: number | null;
  spaAverageMs: number | null;
  spaP95Ms: number | null;
  spaSamples: number;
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
    const threeResources = appResources.filter((entry) =>
      [
        "ThreePreview",
        "three-core",
        "three-controls",
        "three-loaders",
        "three-environment",
        "configure3d-model-analysis",
      ].some((token) => entry.name.includes(token)),
    );
    const threeEngineDuration = threeResources.length
      ? Math.max(...threeResources.map((entry) => entry.duration))
      : null;
    const threeEngineBytes = threeResources.length
      ? threeResources.reduce(
          (sum, entry) => sum + (entry.transferSize || 0),
          0,
        )
      : null;
    let routeDurations: number[] = [];
    try {
      const stored = JSON.parse(
        sessionStorage.getItem("configure3d:route-timings") ?? "[]",
      ) as Array<{ duration?: number }>;
      routeDurations = stored
        .map((entry) => Number(entry.duration))
        .filter((value) => Number.isFinite(value) && value >= 0);
    } catch {
      routeDurations = [];
    }
    const sortedRoutes = [...routeDurations].sort((a, b) => a - b);
    const p95Index = sortedRoutes.length
      ? Math.min(
          sortedRoutes.length - 1,
          Math.ceil(sortedRoutes.length * 0.95) - 1,
        )
      : -1;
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
      threePreviewMs: threeEngineDuration,
      threePreviewBytes: threeEngineBytes,
      spaLastMs: routeDurations.at(-1) ?? null,
      spaAverageMs: routeDurations.length
        ? routeDurations.reduce((sum, value) => sum + value, 0) /
          routeDurations.length
        : null,
      spaP95Ms: p95Index >= 0 ? sortedRoutes[p95Index] : null,
      spaSamples: routeDurations.length,
    });
  }, []);

  const serverTone =
    data.server.totalMs < PERFORMANCE_BUDGETS.serverLoaderMs
      ? "is-success"
      : data.server.totalMs < PERFORMANCE_BUDGETS.serverLoaderMs * 2
        ? "is-warning"
        : "is-danger";

  const budgetRows = [
    {
      label: "Server loader",
      value: data.server.totalMs,
      budget: PERFORMANCE_BUDGETS.serverLoaderMs,
      display: ms(data.server.totalMs),
      target: `≤ ${PERFORMANCE_BUDGETS.serverLoaderMs} ms`,
    },
    {
      label: "Shopify Admin API",
      value: data.server.shopifyMs,
      budget: PERFORMANCE_BUDGETS.shopifyApiMs,
      display: ms(data.server.shopifyMs),
      target: `≤ ${PERFORMANCE_BUDGETS.shopifyApiMs} ms`,
    },
    {
      label: "Database",
      value: data.server.dbMs,
      budget: PERFORMANCE_BUDGETS.databaseMs,
      display: ms(data.server.dbMs),
      target: `≤ ${PERFORMANCE_BUDGETS.databaseMs} ms`,
    },
    {
      label: "SPA navigation p95",
      value: browser?.spaP95Ms ?? null,
      budget: PERFORMANCE_BUDGETS.spaNavigationMs,
      display: browser?.spaP95Ms ? ms(browser.spaP95Ms) : "Collecting",
      target: `≤ ${PERFORMANCE_BUDGETS.spaNavigationMs} ms`,
    },
    {
      label: "3D engine transfer",
      value: browser?.threePreviewBytes ?? null,
      budget: PERFORMANCE_BUDGETS.threeChunkTransferBytes,
      display: browser?.threePreviewBytes
        ? bytes(browser.threePreviewBytes)
        : "Not loaded",
      target: `≤ ${bytes(PERFORMANCE_BUDGETS.threeChunkTransferBytes)}`,
    },
    {
      label: "Largest model",
      value: data.models.largestBytes,
      budget: PERFORMANCE_BUDGETS.modelIdealBytes,
      display: bytes(data.models.largestBytes),
      target: `≤ ${bytes(PERFORMANCE_BUDGETS.modelIdealBytes)} ideal`,
    },
    {
      label: "Peak geometry",
      value: data.models.maxTriangles,
      budget: PERFORMANCE_BUDGETS.modelIdealTriangles,
      display: data.models.maxTriangles
        ? `${Math.round(data.models.maxTriangles / 1000)}k tris`
        : "No report",
      target: `≤ ${Math.round(PERFORMANCE_BUDGETS.modelIdealTriangles / 1000)}k tris`,
    },
  ];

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
            <HelpLabel help="Total server-side work for this Performance route, including auth, Shopify API, and database probes.">
              Loader total
            </HelpLabel>
            <strong>{ms(data.server.totalMs)}</strong>
            <small>Server-side request work</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Round-trip time for a small Shopify Admin GraphQL request from the app server.">
              Shopify API
            </HelpLabel>
            <strong>{ms(data.server.shopifyMs)}</strong>
            <small>Live Admin GraphQL probe</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Time spent on the parallel Prisma aggregate probe against Configure3D data.">
              Database
            </HelpLabel>
            <strong>{ms(data.server.dbMs)}</strong>
            <small>Parallel Prisma aggregate probe</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Time required to validate the embedded Shopify admin session before protected route work begins.">
              Authentication
            </HelpLabel>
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
              <HelpLabel help="95% of recent in-app route transitions were this fast or faster. This better represents perceived admin navigation than an average alone.">
                SPA navigation p95
              </HelpLabel>
              <strong>
                {browser?.spaP95Ms ? ms(browser.spaP95Ms) : "Collecting"}
              </strong>
              <small>
                {browser?.spaSamples ?? 0} in-app navigation samples
              </small>
            </div>
            <div>
              <span>SPA navigation avg</span>
              <strong>
                {browser?.spaAverageMs
                  ? ms(browser.spaAverageMs)
                  : "Collecting"}
              </strong>
              <small>Recent embedded-app route transitions</small>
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
              <span>3D engine load</span>
              <strong>
                {browser?.threePreviewMs
                  ? ms(browser.threePreviewMs)
                  : "Not loaded"}
              </strong>
              <small>Slowest lazy 3D engine chunk duration</small>
            </div>
            <div>
              <HelpLabel help="Network transfer size of the lazy-loaded Three.js engine chunks during this browser session.">
                3D engine transfer
              </HelpLabel>
              <strong>
                {browser?.threePreviewBytes
                  ? bytes(browser.threePreviewBytes)
                  : "Not loaded"}
              </strong>
              <small>Total transfer across lazy 3D engine chunks</small>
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
              <HelpLabel help="Largest persisted 3D source payload. Configure3D recommends keeping customer-delivered models below the ideal 5 MB mobile target.">
                Largest model
              </HelpLabel>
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
              <HelpLabel help="Models over 15 MB or 500k triangles. These exceed Configure3D hard publish/runtime safety thresholds.">
                Heavy models
              </HelpLabel>
              <strong>{data.models.heavy}</strong>
              <small>&gt;15 MB or &gt;500k triangles</small>
            </div>
          </div>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Budgets</div>
              <h3>Performance budget matrix</h3>
              <p>
                Hard targets for keeping the embedded Shopify experience
                responsive.
              </p>
            </div>
          </div>
          <div className="c3d-budget-table">
            {budgetRows.map((row) => {
              const known = row.value !== null;
              const passing = row.value !== null && row.value <= row.budget;
              return (
                <div className="c3d-budget-row" key={row.label}>
                  <span
                    className={`c3d-admin-status-dot ${!known ? "is-neutral" : passing ? "is-good" : "is-warning"}`}
                  />
                  <span className="c3d-budget-copy">
                    <strong>{row.label}</strong>
                    <small>{row.target}</small>
                  </span>
                  <span className="c3d-budget-value">{row.display}</span>
                  <span
                    className={`c3d-resource-pill ${!known ? "" : passing ? "is-success" : "is-warning"}`}
                  >
                    {!known
                      ? "Pending"
                      : passing
                        ? "Within budget"
                        : "Over budget"}
                  </span>
                </div>
              );
            })}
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
        <NextStepCard
          title="Fix the slowest signal first"
          description="If server and Shopify timings are healthy, optimize model payloads next. If model health is healthy, focus on SPA/navigation outliers instead of chasing total bundle size."
          href="/app/models"
          action="Review models"
          secondaryHref="/app/roadmap"
          secondaryAction="See optimization roadmap"
        />
      </div>
    </s-page>
  );
}
