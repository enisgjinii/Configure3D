import type { LoaderFunctionArgs } from "react-router";
import { data, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getOrLoadServerCache } from "../lib/server-cache";
import { getBillingState } from "../saas/merchant.server";
import { HelpLabel, HelpTip } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import "../settings-dashboard.css";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const startedAt = performance.now();
  const { admin, session, billing } = await authenticate.admin(request);
  const shopifyStartedAt = performance.now();
  const [shopifyResult, configuredCount] = await Promise.all([
    getOrLoadServerCache(
      `shopify:settings:${session.shop}`,
      async () => {
        const response = await admin.graphql(
          `#graphql
            query Configure3DSettings {
              shop {
                name
                myshopifyDomain
                currencyCode
                primaryDomain { url }
              }
              products(first: 100) {
                nodes { handle }
              }
            }
          `,
        );
        const payload = (await response.json()) as any;
        const products = (payload.data?.products?.nodes ?? []).filter(
          (product: any) => product.handle !== "configure3d-pricing-component",
        );
        return {
          shop: payload.data?.shop ?? null,
          totalProducts: products.length,
        };
      },
      30_000,
    ),
    prisma.configuratorProduct.count({ where: { shop: session.shop } }),
  ]);
  const billingState = await getBillingState({ billing, shop: session.shop });
  const origin = new URL(request.url).origin;
  const totalMs = performance.now() - startedAt;

  return data(
    {
      shop: shopifyResult.value.shop,
      sessionShop: session.shop,
      totalProducts: shopifyResult.value.totalProducts,
      configuredCount,
      billing: {
        active: billingState.active,
        plan: billingState.plan?.name ?? null,
        price: billingState.plan?.monthlyUsd ?? null,
        isTest: billingState.isTest,
      },
      urls: {
        privacy: `${origin}/privacy`,
        terms: `${origin}/terms`,
        support: `${origin}/support`,
        health: `${origin}/health`,
        billing: `${origin}/app/billing`,
        onboarding: `${origin}/app/onboarding`,
        export: `${origin}/app/export`,
      },
    },
    {
      headers: {
        "Server-Timing": `shopify;dur=${(performance.now() - shopifyStartedAt).toFixed(1)};desc="${shopifyResult.status}", loader;dur=${totalMs.toFixed(1)}`,
        "X-Configure3D-Cache": shopifyResult.status,
      },
    },
  );
};

export default function Settings() {
  const data = useLoaderData<typeof loader>();
  const configuredRate = data.totalProducts
    ? Math.min(
        100,
        Math.round((data.configuredCount / data.totalProducts) * 100),
      )
    : 0;

  return (
    <s-page heading="Settings" inlineSize="large">
      <s-badge slot="accessory" tone="success">
        Production
      </s-badge>
      <s-button
        slot="secondary-actions"
        href="/demo"
        target="auto"
        variant="tertiary"
      >
        Live demo
      </s-button>

      <div className="c3d-settings-shell c3d-layout-workbench">
        <aside className="c3d-settings-nav-wrap">
          <div className="c3d-settings-nav-head">
            <span>Configure3D</span>
            <strong>Settings</strong>
          </div>
          <nav className="c3d-settings-nav" aria-label="Settings sections">
            <a href="#store" className="is-active">
              Store connection
            </a>
            <a href="#storefront">Storefront setup</a>
            <a href="#performance">Performance</a>
            <a href="#billing">Billing</a>
            <a href="#links">App links</a>
          </nav>
          <div className="c3d-settings-nav-foot">
            <span className="c3d-settings-dot" />
            <span>Production service online</span>
          </div>
        </aside>

        <main className="c3d-settings-main">
          <header className="c3d-settings-head">
            <div>
              <div className="c3d-settings-eyebrow">Workspace settings</div>
              <h2>Store & runtime</h2>
              <p>
                Connection, storefront installation, performance defaults, and
                app-level links.
              </p>
            </div>
            <div className="c3d-settings-head-meta">
              <span className="c3d-settings-pill is-success">Live</span>
              <a
                href="https://configure3d.vercel.app"
                target="_blank"
                rel="noreferrer"
              >
                Production ↗
              </a>
            </div>
          </header>

          <section className="c3d-settings-card" id="store">
            <div className="c3d-settings-card-head">
              <div>
                <span className="c3d-settings-eyebrow">Connection</span>
                <h3>
                  Store connection{" "}
                  <HelpTip label="Store connection">
                    This is the Shopify shop bound to the authenticated app
                    session. Configure3D data is always scoped by this shop
                    domain.
                  </HelpTip>
                </h3>
                <p>
                  The Shopify store currently connected to this Configure3D
                  installation.
                </p>
              </div>
              <span className="c3d-settings-pill is-success">Connected</span>
            </div>
            <div className="c3d-store-identity">
              <div className="c3d-store-avatar">
                {(data.shop?.name ?? data.sessionShop)
                  .slice(0, 2)
                  .toUpperCase()}
              </div>
              <div>
                <strong>{data.shop?.name ?? data.sessionShop}</strong>
                <span>{data.shop?.myshopifyDomain ?? data.sessionShop}</span>
              </div>
              {data.shop?.primaryDomain?.url && (
                <a
                  href={data.shop.primaryDomain.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  View store ↗
                </a>
              )}
            </div>
            <div className="c3d-settings-metrics">
              <div>
                <HelpLabel help="Products with a persisted Configure3D workspace in the application database.">
                  Configured products
                </HelpLabel>
                <strong>
                  {data.configuredCount} / {data.totalProducts}
                </strong>
                <small>{configuredRate}% coverage</small>
              </div>
              <div>
                <HelpLabel help="The Shopify shop currency used as the default pricing currency for new configuration workspaces.">
                  Store currency
                </HelpLabel>
                <strong>{data.shop?.currencyCode ?? "—"}</strong>
                <small>Shopify currency</small>
              </div>
              <div>
                <HelpLabel help="The hosted production environment currently serving this embedded Shopify app.">
                  App environment
                </HelpLabel>
                <strong>Production</strong>
                <small>Vercel + Shopify</small>
              </div>
            </div>
          </section>

          <section className="c3d-settings-card" id="storefront">
            <div className="c3d-settings-card-head">
              <div>
                <span className="c3d-settings-eyebrow">Installation</span>
                <h3>Storefront setup</h3>
                <p>
                  Theme App Extension setup without direct theme-code edits.
                </p>
              </div>
              <s-button href="/app" variant="tertiary" tone="neutral">
                Open studio
              </s-button>
            </div>
            <div className="c3d-setup-checklist">
              {[
                [
                  "1",
                  "Configure product",
                  "Choose a product, upload a GLB, map parts and pricing.",
                ],
                [
                  "2",
                  "Open theme editor",
                  "Open Online Store → Themes → Customize on a product template.",
                ],
                [
                  "3",
                  "Add Configure3D block",
                  "Place the app block in the product information section.",
                ],
                [
                  "4",
                  "Save and test",
                  "Verify configuration state and authoritative cart pricing.",
                ],
              ].map(([step, title, detail]) => (
                <div className="c3d-setup-row" key={step}>
                  <span className="c3d-setup-number">{step}</span>
                  <span>
                    <strong>{title}</strong>
                    <small>{detail}</small>
                  </span>
                  <span className="c3d-settings-check">✓</span>
                </div>
              ))}
            </div>
            <div className="c3d-settings-actions">
              <s-button href="/app" variant="primary">
                Open configurator
              </s-button>
              <s-button
                href="/demo"
                target="auto"
                variant="tertiary"
                tone="neutral"
              >
                Preview storefront
              </s-button>
            </div>
          </section>

          <section className="c3d-settings-card" id="performance">
            <div className="c3d-settings-card-head">
              <div>
                <span className="c3d-settings-eyebrow">Runtime</span>
                <h3>
                  3D performance defaults{" "}
                  <HelpTip label="Performance defaults">
                    These are platform budgets and adaptive runtime defaults,
                    not hard guarantees for every device or network.
                  </HelpTip>
                </h3>
                <p>
                  Recommended production targets for fast desktop and mobile
                  startup.
                </p>
              </div>
              <span className="c3d-settings-pill">Adaptive</span>
            </div>
            <div className="c3d-settings-table">
              <div className="c3d-settings-table-row">
                <span>
                  <strong>Model download</strong>
                  <small>Target payload for a fast mobile start.</small>
                </span>
                <span>&lt; 5 MB</span>
              </div>
              <div className="c3d-settings-table-row">
                <span>
                  <strong>Geometry</strong>
                  <small>Recommended triangle budget per product.</small>
                </span>
                <span>&lt; 200k</span>
              </div>
              <div className="c3d-settings-table-row">
                <span>
                  <strong>Viewport lifecycle</strong>
                  <small>Pause rendering when hidden or off-screen.</small>
                </span>
                <span>Lazy</span>
              </div>
              <div className="c3d-settings-table-row">
                <span>
                  <strong>Rendering profile</strong>
                  <small>
                    Adaptive pixel ratio, browser caching, and Meshopt support.
                  </small>
                </span>
                <span>Automatic</span>
              </div>
            </div>
          </section>

          <section className="c3d-settings-card" id="billing">
            <div className="c3d-settings-card-head is-compact">
              <div>
                <span className="c3d-settings-eyebrow">Plan</span>
                <h3>
                  Billing{" "}
                  <HelpTip label="Shopify billing">
                    Paid merchants approve recurring charges through Shopify
                    Billing. Development access is scoped separately and creates
                    no Shopify charge.
                  </HelpTip>
                </h3>
                <p>
                  Subscriptions, trials, upgrades, and cancellation are handled
                  securely by Shopify.
                </p>
              </div>
              <span
                className={`c3d-settings-pill ${data.billing.active ? "is-success" : "is-info"}`}
              >
                {data.billing.active
                  ? `${data.billing.plan} · $${data.billing.price}/month`
                  : "Plan required"}
              </span>
            </div>
            <div className="c3d-settings-card-actions">
              <s-button href="/app/billing" variant="primary">
                Manage billing
              </s-button>
              <s-button href="/app/onboarding" variant="tertiary">
                Open onboarding
              </s-button>
              <s-button href="/app/export" target="_blank" variant="tertiary">
                Export account data
              </s-button>
            </div>
          </section>

          <section className="c3d-settings-card" id="links">
            <div className="c3d-settings-card-head">
              <div>
                <span className="c3d-settings-eyebrow">Resources</span>
                <h3>
                  Public app links{" "}
                  <HelpTip label="Public app links">
                    These endpoints are intentionally public for legal, health,
                    support, and merchant-access requirements. Admin workspace
                    data remains authenticated.
                  </HelpTip>
                </h3>
                <p>
                  Operational, legal, and support endpoints for the installed
                  app.
                </p>
              </div>
            </div>
            <div className="c3d-settings-link-list">
              {[
                ["Privacy policy", data.urls.privacy],
                ["Terms of service", data.urls.terms],
                ["Support", data.urls.support],
                ["Service health", data.urls.health],
                ["Billing & plans", data.urls.billing],
                ["Onboarding", data.urls.onboarding],
                ["Account data export", data.urls.export],
                ["Public live demo", "https://configure3d.vercel.app/demo"],
              ].map(([label, href]) => (
                <a href={href} target="_blank" rel="noreferrer" key={label}>
                  <span>{label}</span>
                  <span>↗</span>
                </a>
              ))}
            </div>
          </section>

          <NextStepCard
            title="Keep the account launch-ready"
            description="Use onboarding for merchant setup, Performance for runtime budgets, and Export before major migrations or support investigations."
            href="/app/onboarding"
            action="Review onboarding"
            secondaryHref="/app/roadmap"
            secondaryAction="See what is next"
          />
        </main>
      </div>
    </s-page>
  );
}
