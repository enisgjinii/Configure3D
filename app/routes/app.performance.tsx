import { useEffect, useState } from "react";
import type {
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { data, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { PERFORMANCE_BUDGETS } from "../performance-budgets";
import { HelpLabel } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import {
  invalidateAdminRouteDataKey,
  loadAdminRouteData,
} from "../lib/admin-route-cache.server";
import { getServerCacheDiagnostics } from "../lib/server-cache";
import {
  getClientRouteCacheDiagnostics,
  loadClientRouteData,
} from "../lib/client-route-cache";
import { getSessionStorageDiagnostics } from "../lib/fast-prisma-session-storage.server";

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
  const sessionStorage = getSessionStorageDiagnostics();
  const url = new URL(request.url);
  const forceRefresh = url.searchParams.get("refresh") === "1";
  if (forceRefresh) {
    invalidateAdminRouteDataKey(session.shop, "performance-db-ping");
    invalidateAdminRouteDataKey(session.shop, "performance-db-probe");
    invalidateAdminRouteDataKey(session.shop, "performance-shopify-probe");
  }

  const dbPingStartedAt = performance.now();
  const dbPingPromise = loadAdminRouteData(
    session.shop,
    "performance-db-ping",
    async () => {
      const started = performance.now();
      await prisma.$queryRaw`SELECT 1`;
      return { ms: performance.now() - started };
    },
    30_000,
  );

  const dbStartedAt = performance.now();
  const dbPromise = loadAdminRouteData(
    session.shop,
    "performance-db-probe",
    async () => {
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
    },
    30_000,
  );

  const shopifyStartedAt = performance.now();
  const shopifyPromise = loadAdminRouteData(
    session.shop,
    "performance-shopify-probe",
    async () => {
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
    },
    30_000,
  );

  const [dbPingCached, dbCached, shopifyCached] = await Promise.all([
    dbPingPromise,
    dbPromise,
    shopifyPromise,
  ]);
  const dbPingRequestMs = performance.now() - dbPingStartedAt;
  const dbPingMs = dbPingCached.value.ms;
  const dbRequestMs = performance.now() - dbStartedAt;
  const shopifyRequestMs = performance.now() - shopifyStartedAt;
  const db = dbCached.value;
  const shopify = shopifyCached.value;
  const serverCache = getServerCacheDiagnostics();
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
    ...(dbPingMs > PERFORMANCE_BUDGETS.databaseMs
      ? [
          "Database round-trip latency is above 250 ms. Check region/connection pooling before optimizing individual queries.",
        ]
      : db.ms > PERFORMANCE_BUDGETS.databaseMs
        ? [
            "Database connection is healthy, but the aggregate workload is above 250 ms. Keep list routes on narrow selects and cached aggregates.",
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
        dbMs: dbRequestMs,
        dbPingMs,
        dbPingRequestMs,
        dbPingCache: dbPingCached.status,
        dbFreshMs: db.ms,
        shopifyMs: shopifyRequestMs,
        shopifyFreshMs: shopify.ms,
        dbCache: dbCached.status,
        shopifyCache: shopifyCached.status,
        sessionStorage,
        cache: serverCache,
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
        "Server-Timing": `auth;dur=${authMs.toFixed(1)}, shopify;dur=${shopifyRequestMs.toFixed(1)};desc="${shopifyCached.status}", db;dur=${dbRequestMs.toFixed(1)};desc="${dbCached.status}", dbping;dur=${dbPingRequestMs.toFixed(1)};desc="${dbPingCached.status}; fresh ${dbPingMs.toFixed(1)}ms", loader;dur=${totalMs.toFixed(1)}`,
      },
    },
  );
};

export const clientLoader = ({
  request,
  serverLoader,
}: ClientLoaderFunctionArgs) => {
  if (new URL(request.url).searchParams.get("refresh") === "1") {
    return serverLoader();
  }
  return loadClientRouteData(
    "performance",
    () => serverLoader(),
    10_000,
    60_000,
  );
};

type RouteTimingSample = {
  path: string;
  duration: number;
  at: number;
  prefetched?: boolean;
};

type RouteTimingAggregate = {
  path: string;
  count: number;
  averageMs: number;
  p95Ms: number;
  lastMs: number;
  prefetchedRate: number;
};

type BrowserMetrics = {
  navigationMs: number | null;
  resourceCount: number;
  transferredBytes: number;
  decodedBytes: number;
  threePreviewMs: number | null;
  threePreviewBytes: number | null;
  threeEngineObserved: boolean;
  spaLastMs: number | null;
  spaAverageMs: number | null;
  spaP95Ms: number | null;
  spaSamples: number;
  routeAggregates: RouteTimingAggregate[];
  recentRoutes: RouteTimingSample[];
};

export default function PerformancePage() {
  const data = useLoaderData<typeof loader>();
  const [browser, setBrowser] = useState<BrowserMetrics | null>(null);
  const clientCache = getClientRouteCacheDiagnostics();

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
    let routeSamples: RouteTimingSample[] = [];
    try {
      const stored = JSON.parse(
        sessionStorage.getItem("configure3d:route-timings:v2") ?? "[]",
      ) as RouteTimingSample[];
      const cutoff = Date.now() - 15 * 60_000;
      routeSamples = stored.filter(
        (entry) =>
          Number(entry.at ?? 0) >= cutoff &&
          Number.isFinite(Number(entry.duration)) &&
          Number(entry.duration) >= 0 &&
          Number(entry.duration) <= 10_000,
      );
    } catch {
      routeSamples = [];
    }
    const routeDurations = routeSamples.map((entry) => entry.duration);
    const normalizePath = (path: string) => {
      const clean = path.split("?")[0] || path;
      return clean.replace(/^\/app\/products\/[^/]+$/, "/app/products/:id");
    };
    const grouped = new Map<string, RouteTimingSample[]>();
    for (const sample of routeSamples) {
      const key = normalizePath(sample.path);
      grouped.set(key, [...(grouped.get(key) ?? []), sample]);
    }
    const routeAggregates: RouteTimingAggregate[] = [...grouped.entries()]
      .map(([path, samples]) => {
        const values = samples
          .map((entry) => entry.duration)
          .sort((a, b) => a - b);
        const index = Math.min(
          values.length - 1,
          Math.ceil(values.length * 0.95) - 1,
        );
        return {
          path,
          count: samples.length,
          averageMs:
            values.reduce((sum, value) => sum + value, 0) / values.length,
          p95Ms: values[index] ?? 0,
          lastMs: samples.at(-1)?.duration ?? 0,
          prefetchedRate:
            samples.filter((entry) => entry.prefetched).length / samples.length,
        };
      })
      .sort((a, b) => b.p95Ms - a.p95Ms);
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
      threeEngineObserved: threeResources.length > 0,
      spaLastMs: routeDurations.at(-1) ?? null,
      spaAverageMs: routeDurations.length
        ? routeDurations.reduce((sum, value) => sum + value, 0) /
          routeDurations.length
        : null,
      spaP95Ms: p95Index >= 0 ? sortedRoutes[p95Index] : null,
      spaSamples: routeDurations.length,
      routeAggregates,
      recentRoutes: routeSamples.slice(-8).reverse(),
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
      label: "Database round-trip",
      value: data.server.dbPingMs,
      budget: PERFORMANCE_BUDGETS.databaseMs,
      display: ms(data.server.dbPingMs),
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
      value: browser?.threeEngineObserved
        ? (browser.threePreviewBytes ?? 0)
        : null,
      budget: PERFORMANCE_BUDGETS.threeChunkTransferBytes,
      display: !browser?.threeEngineObserved
        ? "Not measured"
        : browser.threePreviewBytes === 0
          ? "Cached"
          : bytes(browser.threePreviewBytes ?? 0),
      target: `≤ ${bytes(PERFORMANCE_BUDGETS.threeChunkTransferBytes)}`,
    },
    {
      label: "Largest model",
      value: data.models.largestBytes > 0 ? data.models.largestBytes : null,
      budget: PERFORMANCE_BUDGETS.modelIdealBytes,
      display:
        data.models.largestBytes > 0
          ? bytes(data.models.largestBytes)
          : "Not measured",
      target: `≤ ${bytes(PERFORMANCE_BUDGETS.modelIdealBytes)} ideal`,
    },
    {
      label: "Peak geometry",
      value: data.models.maxTriangles > 0 ? data.models.maxTriangles : null,
      budget: PERFORMANCE_BUDGETS.modelIdealTriangles,
      display: data.models.maxTriangles
        ? `${Math.round(data.models.maxTriangles / 1000)}k tris`
        : "Not measured",
      target: `≤ ${Math.round(PERFORMANCE_BUDGETS.modelIdealTriangles / 1000)}k tris`,
    },
  ];

  const scoredRows = budgetRows.filter((row) => row.value !== null);
  const performanceScore = scoredRows.length
    ? Math.round(
        scoredRows.reduce((sum, row) => {
          const ratio = Number(row.value) / row.budget;
          const score =
            ratio <= 1 ? 100 : ratio <= 1.5 ? 75 : ratio <= 2 ? 50 : 25;
          return sum + score;
        }, 0) / scoredRows.length,
      )
    : null;
  const performanceGrade =
    performanceScore === null
      ? "—"
      : performanceScore >= 95
        ? "A+"
        : performanceScore >= 90
          ? "A"
          : performanceScore >= 80
            ? "B"
            : performanceScore >= 70
              ? "C"
              : performanceScore >= 60
                ? "D"
                : "E";
  const performanceLabel =
    performanceScore === null
      ? "Collecting"
      : performanceScore >= 90
        ? "Excellent"
        : performanceScore >= 80
          ? "Good"
          : performanceScore >= 70
            ? "Needs tuning"
            : "Needs attention";

  const bottlenecks = budgetRows
    .filter((row) => row.value !== null)
    .map((row) => ({ ...row, ratio: Number(row.value) / row.budget }))
    .sort((a, b) => b.ratio - a.ratio);
  const primaryBottleneck = bottlenecks[0] ?? null;
  const bottleneckHealthy = !primaryBottleneck || primaryBottleneck.ratio <= 1;
  const diagnosis = bottleneckHealthy
    ? "Measured signals are currently within their target budgets."
    : `${primaryBottleneck.label} is ${primaryBottleneck.ratio.toFixed(1)}× its target budget and is the first place to optimize.`;

  return (
    <s-page heading="Performance" inlineSize="large">
      <s-button
        slot="secondary-actions"
        href="/app/performance?refresh=1"
        variant="tertiary"
      >
        Refresh probes
      </s-button>
      <s-button slot="secondary-actions" href="/app" variant="tertiary">
        Open Studio
      </s-button>
      <div className="c3d-resource-page c3d-layout-wide">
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

        <section className="c3d-performance-summary">
          <div className="c3d-performance-score">
            <span>Performance score</span>
            <div className="c3d-performance-score-line">
              <strong>{performanceScore ?? "—"}</strong>
              <span>{performanceGrade}</span>
            </div>
            <small>
              {performanceLabel} · {scoredRows.length} measured budgets
            </small>
          </div>
          <div className="c3d-performance-diagnosis">
            <span>Primary diagnosis</span>
            <strong>
              {bottleneckHealthy
                ? "No measured bottleneck"
                : primaryBottleneck?.label}
            </strong>
            <p>{diagnosis}</p>
          </div>
          <div className="c3d-performance-cache-state">
            <span>Probe cache</span>
            <strong>
              {Math.round(data.server.cache.hitRate * 100)}% hit rate
            </strong>
            <small>
              {data.server.cache.entries} warm entries ·{" "}
              {data.server.cache.hits}/{data.server.cache.total} hits
            </small>
          </div>
        </section>

        <details className="c3d-performance-explain">
          <summary>
            <span>
              <strong>Why is this slow?</strong>
              <small>
                Break down the current route and navigation signals.
              </small>
            </span>
            <span>Inspect ↘</span>
          </summary>
          <div className="c3d-performance-explain-grid">
            <div>
              <span>Authentication</span>
              <strong>{ms(data.server.authMs)}</strong>
              <p>
                Shopify embedded-session validation. Session storage:{" "}
                {data.server.sessionStorage.durationMs.toFixed(1)} ms ·{" "}
                {data.server.sessionStorage.cache}. If auth is high while
                session storage is low, Shopify token exchange/session
                validation is the remaining path.
              </p>
            </div>
            <div>
              <span>Shopify API</span>
              <strong>
                {ms(data.server.shopifyMs)} · {data.server.shopifyCache}
              </strong>
              <p>
                Current route cost. Last fresh Shopify probe:{" "}
                {ms(data.server.shopifyFreshMs)}. Cache hits reuse that probe
                without paying the network round-trip again.
              </p>
            </div>
            <div>
              <span>Database</span>
              <strong>
                {ms(data.server.dbMs)} · {data.server.dbCache}
              </strong>
              <p>
                Current aggregate route cost. Live DB round-trip:{" "}
                {ms(data.server.dbPingMs)}; last fresh aggregate:{" "}
                {ms(data.server.dbFreshMs)}. This separates connection latency
                from query workload.
              </p>
            </div>
            <div>
              <span>SPA navigation</span>
              <strong>
                {browser?.spaP95Ms
                  ? ms(browser.spaP95Ms)
                  : "Collecting fresh samples"}
              </strong>
              <p>
                Only fresh GET route transitions are measured now. Form
                submissions, publish actions, stale samples, and full page
                reloads are excluded from p95.
              </p>
            </div>
          </div>
        </details>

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
            <small>
              {data.server.shopifyCache} · fresh{" "}
              {ms(data.server.shopifyFreshMs)}
            </small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Time spent on the parallel Prisma aggregate probe against Configure3D data.">
              Database
            </HelpLabel>
            <strong>{ms(data.server.dbPingMs)}</strong>
            <small>round-trip · aggregate {ms(data.server.dbFreshMs)}</small>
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
              <HelpLabel help="Share of route loader reads served immediately from this tab's in-memory stale-while-revalidate cache.">
                Route data cache
              </HelpLabel>
              <strong>{Math.round(clientCache.memoryHitRate * 100)}%</strong>
              <small>
                {clientCache.entries} entries ·{" "}
                {clientCache.hits + clientCache.staleHits} memory hits
              </small>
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
                {!browser?.threeEngineObserved
                  ? "Not measured"
                  : browser.threePreviewBytes === 0
                    ? "Cached"
                    : bytes(browser.threePreviewBytes ?? 0)}
              </strong>
              <small>Total transfer across lazy 3D engine chunks</small>
            </div>
          </div>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Navigation profiler</div>
              <h3>Slowest in-app routes</h3>
              <p>
                Fresh GET navigations from the last 15 minutes, grouped by
                route.
              </p>
            </div>
            <span className="c3d-resource-pill">
              {browser?.spaSamples ?? 0} samples
            </span>
          </div>
          {browser?.routeAggregates.length ? (
            <div className="c3d-route-profiler">
              {browser.routeAggregates.slice(0, 6).map((route) => {
                const ratio = route.p95Ms / PERFORMANCE_BUDGETS.spaNavigationMs;
                return (
                  <div className="c3d-route-profiler-row" key={route.path}>
                    <span
                      className={`c3d-admin-status-dot ${ratio <= 1 ? "is-good" : ratio <= 2 ? "is-warning" : "is-danger"}`}
                    />
                    <span className="c3d-route-profiler-path">
                      <strong>{route.path}</strong>
                      <small>
                        {route.count} sample{route.count === 1 ? "" : "s"} ·{" "}
                        {Math.round(route.prefetchedRate * 100)}% prefetched
                      </small>
                    </span>
                    <span>
                      <small>Avg</small>
                      <strong>{ms(route.averageMs)}</strong>
                    </span>
                    <span>
                      <small>p95</small>
                      <strong>{ms(route.p95Ms)}</strong>
                    </span>
                    <span>
                      <small>Last</small>
                      <strong>{ms(route.lastMs)}</strong>
                    </span>
                    <span
                      className={`c3d-resource-pill ${ratio <= 1 ? "is-success" : "is-warning"}`}
                    >
                      {ratio <= 1 ? "Healthy" : `${ratio.toFixed(1)}× budget`}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>Collecting route samples</strong>
              <span>
                Navigate between Configure3D pages a few times to populate
                route-level p95 data.
              </span>
            </div>
          )}
          {browser?.recentRoutes.length ? (
            <details className="c3d-route-history">
              <summary>Recent navigation samples</summary>
              <div>
                {browser.recentRoutes.map((sample, index) => (
                  <span key={`${sample.at}-${index}`}>
                    <code>{sample.path}</code>
                    <strong>{ms(sample.duration)}</strong>
                    <small>
                      {sample.prefetched ? "prefetched" : "cold intent"}
                    </small>
                  </span>
                ))}
              </div>
            </details>
          ) : null}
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
              <strong>
                {data.models.knownBytes > 0
                  ? bytes(data.models.knownBytes)
                  : "Not measured"}
              </strong>
              <small>Across persisted asset records</small>
            </div>
            <div>
              <span>Original payload</span>
              <strong>
                {data.models.originalBytes > 0
                  ? bytes(data.models.originalBytes)
                  : "Not measured"}
              </strong>
              <small>Preserved source files</small>
            </div>
            <div>
              <HelpLabel help="Largest persisted 3D source payload. Configure3D recommends keeping customer-delivered models below the ideal 5 MB mobile target.">
                Largest model
              </HelpLabel>
              <strong>
                {data.models.largestBytes > 0
                  ? bytes(data.models.largestBytes)
                  : "Not measured"}
              </strong>
              <small>Ideal runtime target &lt; 5 MB</small>
            </div>
            <div>
              <span>Peak geometry</span>
              <strong>
                {data.models.maxTriangles
                  ? `${Math.round(data.models.maxTriangles / 1000)}k`
                  : "Not measured"}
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
                      ? "Not measured"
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
