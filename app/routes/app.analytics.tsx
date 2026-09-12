import type {
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { useLoaderData } from "react-router";
import { loadClientRouteData } from "../lib/client-route-cache";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { ensureMerchantAccount } from "../saas/merchant.server";
import { planFromKey } from "../saas/plans";
import { HelpLabel } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import { loadAdminRouteData } from "../lib/admin-route-cache.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const account = await ensureMerchantAccount({ shop: session.shop });
  const plan = planFromKey(account.planKey);
  const retentionDays = plan?.analyticsDays ?? 30;
  const retentionCutoff = new Date(Date.now() - retentionDays * 86400000);
  await loadAdminRouteData(
    session.shop,
    "analytics-retention-cleanup",
    async () => {
      await prisma.runtimeEvent.deleteMany({
        where: { shop: session.shop, createdAt: { lt: retentionCutoff } },
      });
      return true;
    },
    60 * 60_000,
  );
  const since = new Date(Date.now() - Math.min(retentionDays, 30) * 86400000);
  const cached = await loadAdminRouteData(
    session.shop,
    "analytics",
    () =>
      Promise.all([
        prisma.runtimeEvent.groupBy({
          by: ["eventType"],
          where: { shop: session.shop, createdAt: { gte: since } },
          _count: { _all: true },
        }),
        prisma.runtimeEvent.findMany({
          where: {
            shop: session.shop,
            createdAt: { gte: since },
            sessionId: { not: null },
          },
          distinct: ["sessionId"],
          select: { sessionId: true },
        }),
        prisma.configuratorProduct.findMany({
          where: { shop: session.shop },
          select: { id: true, title: true, shopifyProductId: true },
        }),
        prisma.runtimeEvent.findMany({
          where: { shop: session.shop, createdAt: { gte: since } },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            eventType: true,
            shopifyProductId: true,
            createdAt: true,
            metadata: true,
          },
        }),
      ]),
    10_000,
  );
  const [groups, sessions, products, recent] = cached.value;
  const counts = Object.fromEntries(
    groups.map((g) => [g.eventType, g._count._all]),
  );
  const productMap = new Map(products.map((p) => [p.shopifyProductId, p]));
  const productStats = products
    .map((product) => {
      const events = recent.filter(
        (event) => event.shopifyProductId === product.shopifyProductId,
      );
      return {
        id: product.id,
        title: product.title,
        views: events.filter((e) => e.eventType === "runtime_loaded").length,
        carts: events.filter((e) => e.eventType === "add_to_cart").length,
        shares: events.filter((e) => e.eventType === "configuration_shared")
          .length,
      };
    })
    .sort((a, b) => b.views - a.views);
  return {
    retentionDays,
    periodDays: Math.min(retentionDays, 30),
    uniqueSessions: sessions.length,
    counts,
    productStats,
    recent: recent.slice(0, 15).map((event) => ({
      ...event,
      productTitle:
        productMap.get(event.shopifyProductId ?? "")?.title ?? "Product",
      createdAt: event.createdAt.toISOString(),
    })),
  };
};

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("analytics", () => serverLoader(), 5000, 30000);

export default function AnalyticsPage() {
  const data = useLoaderData<typeof loader>();
  const views = Number(data.counts.runtime_loaded ?? 0);
  const carts = Number(data.counts.add_to_cart ?? 0);
  const interactions = Number(data.counts.first_interaction ?? 0);
  const conversion = views ? ((carts / views) * 100).toFixed(1) : "0.0";
  return (
    <s-page heading="Analytics" inlineSize="large">
      <div className="c3d-resource-page">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Storefront intelligence</div>
            <h2>Configurator performance</h2>
            <p>
              Anonymous product-level events from the live Configure3D
              storefront runtime.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-info">
              Last {data.periodDays} days
            </span>
            <span className="c3d-resource-pill">
              {data.retentionDays}-day retention
            </span>
          </div>
        </header>
        <div className="c3d-resource-kpis">
          <div className="c3d-resource-kpi">
            <HelpLabel help="A load is recorded when the live Configure3D runtime mounts on a configured product page.">
              Configurator loads
            </HelpLabel>
            <strong>{views}</strong>
            <small>Runtime mounted on product pages</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Anonymous browser sessions observed by the storefront runtime. Configure3D does not store customer identity for this metric.">
              Unique sessions
            </HelpLabel>
            <strong>{data.uniqueSessions}</strong>
            <small>Anonymous browser sessions</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Sessions where a shopper first interacted with the 3D configuration experience.">
              Interactions
            </HelpLabel>
            <strong>{interactions}</strong>
            <small>Customers who changed the configuration</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Configured add-to-cart events divided by configurator loads in the current analytics window.">
              Add-to-cart rate
            </HelpLabel>
            <strong>{conversion}%</strong>
            <small>{carts} configured carts</small>
          </div>
        </div>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Products</div>
              <h3>Product engagement</h3>
              <p>Recent event counts by configurator product.</p>
            </div>
          </div>
          <div className="c3d-resource-list">
            {data.productStats.map((product) => (
              <a
                className="c3d-resource-row"
                href={`/app/products/${product.id}?section=analytics`}
                key={product.id}
              >
                <span className="c3d-resource-row-main">
                  <strong>{product.title}</strong>
                  <small>Live storefront telemetry</small>
                </span>
                <span className="c3d-resource-cell">
                  <small>Loads</small>
                  <span>{product.views}</span>
                </span>
                <span className="c3d-resource-cell">
                  <small>Carts</small>
                  <span>{product.carts}</span>
                </span>
                <span className="c3d-resource-cell">
                  <small>Shares</small>
                  <span>{product.shares}</span>
                </span>
                <span className="c3d-resource-arrow">→</span>
              </a>
            ))}
          </div>
        </section>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Live feed</div>
              <h3>Recent storefront events</h3>
            </div>
          </div>
          <div className="c3d-resource-list">
            {data.recent.map((event, i) => (
              <div className="c3d-resource-row" key={`${event.createdAt}-${i}`}>
                <span className="c3d-resource-row-main">
                  <strong>{event.productTitle}</strong>
                  <small>{event.eventType.replaceAll("_", " ")}</small>
                </span>
                <span className="c3d-resource-cell">
                  <small>Time</small>
                  <span>{new Date(event.createdAt).toLocaleString()}</span>
                </span>
              </div>
            ))}
          </div>
        </section>
        <NextStepCard
          title="Use analytics to improve the default experience"
          description="Products with strong loads but weak interaction or cart conversion are the best candidates for camera, option-order, pricing, and model-performance improvements."
          href="/app/performance"
          action="Check performance"
          secondaryHref="/app/roadmap"
          secondaryAction="View analytics roadmap"
        />
      </div>
    </s-page>
  );
}
