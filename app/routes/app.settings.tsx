import { useEffect, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { data, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getOrLoadServerCache } from "../lib/server-cache";
import { getBillingState } from "../saas/merchant.server";
import { HelpTip } from "../components/HelpTip";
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
  const [activeSection, setActiveSection] = useState("overview");

  useEffect(() => {
    const sectionIds = [
      "overview",
      "storefront",
      "performance",
      "billing",
      "resources",
    ];
    const nodes = sectionIds
      .map((id) => document.getElementById(id))
      .filter((node): node is HTMLElement => Boolean(node));
    if (!nodes.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (visible?.target.id) setActiveSection(visible.target.id);
      },
      { rootMargin: "-18% 0px -62% 0px", threshold: [0.08, 0.25, 0.5] },
    );
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);
  const configuredRate = data.totalProducts
    ? Math.min(
        100,
        Math.round((data.configuredCount / data.totalProducts) * 100),
      )
    : 0;
  const shopName = data.shop?.name ?? data.sessionShop;
  const shopDomain = data.shop?.myshopifyDomain ?? data.sessionShop;
  const billingLabel = data.billing.active
    ? `${data.billing.plan} · $${data.billing.price}/month`
    : "Plan required";

  const setupSteps = [
    {
      step: "01",
      title: "Configure a product",
      detail:
        "Choose a Shopify product, upload its GLB, then map parts and pricing.",
    },
    {
      step: "02",
      title: "Open the theme editor",
      detail: "Open Online Store → Themes → Customize on a product template.",
    },
    {
      step: "03",
      title: "Add the Configure3D block",
      detail:
        "Place the app block where shoppers should configure the product.",
    },
    {
      step: "04",
      title: "Save and test checkout",
      detail:
        "Verify storefront state, cart handoff, and authoritative pricing.",
    },
  ];

  const performanceDefaults = [
    ["Model download", "Target payload for a fast mobile start.", "< 5 MB"],
    ["Geometry", "Recommended triangle budget per product.", "< 200k"],
    [
      "Viewport lifecycle",
      "Pause rendering when hidden or off-screen.",
      "Lazy",
    ],
    [
      "Rendering profile",
      "Adaptive pixel ratio, cache, and Meshopt support.",
      "Automatic",
    ],
  ];

  const resourceLinks = [
    ["Privacy policy", "Legal", data.urls.privacy],
    ["Terms of service", "Legal", data.urls.terms],
    ["Support", "Help", data.urls.support],
    ["Service health", "Operations", data.urls.health],
    ["Billing & plans", "Account", data.urls.billing],
    ["Onboarding", "Setup", data.urls.onboarding],
    ["Account data export", "Data", data.urls.export],
    ["Public live demo", "Preview", "https://configure3d.vercel.app/demo"],
  ];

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
        <aside
          className="c3d-settings-sidebar"
          aria-label="Settings navigation"
        >
          <div className="c3d-settings-sidebar-head">
            <span>Configure3D</span>
            <strong>Workspace settings</strong>
          </div>
          <nav className="c3d-settings-sidebar-nav">
            <a
              href="#overview"
              className={activeSection === "overview" ? "is-active" : undefined}
              onClick={() => setActiveSection("overview")}
            >
              <span>Overview</span>
              <small>Store, status, coverage</small>
            </a>
            <a
              href="#storefront"
              className={
                activeSection === "storefront" ? "is-active" : undefined
              }
              onClick={() => setActiveSection("storefront")}
            >
              <span>Storefront</span>
              <small>Theme installation</small>
            </a>
            <a
              href="#performance"
              className={
                activeSection === "performance" ? "is-active" : undefined
              }
              onClick={() => setActiveSection("performance")}
            >
              <span>Runtime</span>
              <small>3D performance defaults</small>
            </a>
            <a
              href="#billing"
              className={activeSection === "billing" ? "is-active" : undefined}
              onClick={() => setActiveSection("billing")}
            >
              <span>Billing</span>
              <small>Plan and account</small>
            </a>
            <a
              href="#resources"
              className={
                activeSection === "resources" ? "is-active" : undefined
              }
              onClick={() => setActiveSection("resources")}
            >
              <span>Resources</span>
              <small>Legal, support, export</small>
            </a>
          </nav>
          <div className="c3d-settings-sidebar-status">
            <span className="c3d-settings-status-dot" />
            <div>
              <strong>Production online</strong>
              <small>Vercel + Shopify</small>
            </div>
          </div>
        </aside>

        <main className="c3d-settings-main">
          <header className="c3d-settings-pagehead">
            <div>
              <div className="c3d-settings-eyebrow">Workspace settings</div>
              <h2>Store, storefront & runtime</h2>
              <p>
                Manage how Configure3D connects to this Shopify store, appears
                on the storefront, performs at runtime, and handles
                account-level resources.
              </p>
            </div>
            <div className="c3d-settings-pagehead-actions">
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

          <section className="c3d-settings-overview" id="overview">
            <div className="c3d-settings-overview-main">
              <div className="c3d-store-avatar-lg">
                {shopName.slice(0, 2).toUpperCase()}
              </div>
              <div className="c3d-settings-store-copy">
                <div className="c3d-settings-section-kicker">
                  Connected store
                </div>
                <h3>{shopName}</h3>
                <p>{shopDomain}</p>
              </div>
              <span className="c3d-settings-pill is-success">Connected</span>
              {data.shop?.primaryDomain?.url && (
                <a
                  className="c3d-settings-inline-link"
                  href={data.shop.primaryDomain.url}
                  target="_blank"
                  rel="noreferrer"
                >
                  View store ↗
                </a>
              )}
            </div>

            <div className="c3d-settings-overview-stats">
              <div>
                <span>Configured products</span>
                <strong>
                  {data.configuredCount} / {data.totalProducts}
                </strong>
                <small>{configuredRate}% store coverage</small>
              </div>
              <div>
                <span>Store currency</span>
                <strong>{data.shop?.currencyCode ?? "—"}</strong>
                <small>Shopify default</small>
              </div>
              <div>
                <span>Environment</span>
                <strong>Production</strong>
                <small>Vercel + Shopify</small>
              </div>
              <div>
                <span>Plan</span>
                <strong>{data.billing.plan ?? "Not selected"}</strong>
                <small>
                  {data.billing.active ? "Billing active" : "Action required"}
                </small>
              </div>
            </div>
          </section>

          <div className="c3d-settings-grid c3d-settings-grid-primary">
            <section className="c3d-settings-panel" id="storefront">
              <div className="c3d-settings-panel-head">
                <div>
                  <span className="c3d-settings-section-kicker">
                    Storefront
                  </span>
                  <h3>Installation checklist</h3>
                  <p>
                    Install Configure3D through the Theme App Extension without
                    editing theme code directly.
                  </p>
                </div>
                <s-button href="/app" variant="tertiary" tone="neutral">
                  Open studio
                </s-button>
              </div>

              <div className="c3d-settings-steps">
                {setupSteps.map((item) => (
                  <div className="c3d-settings-step" key={item.step}>
                    <span className="c3d-settings-step-index">{item.step}</span>
                    <div>
                      <strong>{item.title}</strong>
                      <small>{item.detail}</small>
                    </div>
                    <span className="c3d-settings-step-check">✓</span>
                  </div>
                ))}
              </div>

              <div className="c3d-settings-panel-actions">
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

            <section className="c3d-settings-panel" id="performance">
              <div className="c3d-settings-panel-head">
                <div>
                  <span className="c3d-settings-section-kicker">Runtime</span>
                  <h3>
                    Performance defaults{" "}
                    <HelpTip label="Performance defaults">
                      These are recommended platform budgets and adaptive
                      runtime defaults, not hard guarantees for every device or
                      network.
                    </HelpTip>
                  </h3>
                  <p>
                    Practical production targets for fast desktop and mobile
                    startup.
                  </p>
                </div>
                <span className="c3d-settings-pill">Adaptive</span>
              </div>

              <div className="c3d-settings-runtime-list">
                {performanceDefaults.map(([label, detail, value]) => (
                  <div className="c3d-settings-runtime-row" key={label}>
                    <div>
                      <strong>{label}</strong>
                      <small>{detail}</small>
                    </div>
                    <span>{value}</span>
                  </div>
                ))}
              </div>

              <div className="c3d-settings-panel-actions is-quiet">
                <s-button href="/app/performance" variant="tertiary">
                  Open performance
                </s-button>
                <s-button href="/app/health" variant="tertiary">
                  Review health
                </s-button>
              </div>
            </section>
          </div>

          <div className="c3d-settings-grid c3d-settings-grid-secondary">
            <section className="c3d-settings-panel" id="billing">
              <div className="c3d-settings-panel-head">
                <div>
                  <span className="c3d-settings-section-kicker">Account</span>
                  <h3>
                    Billing & plan{" "}
                    <HelpTip label="Shopify billing">
                      Paid merchants approve recurring charges through Shopify
                      Billing. Development access is scoped separately and
                      creates no Shopify charge.
                    </HelpTip>
                  </h3>
                  <p>
                    Subscriptions, trials, upgrades, and cancellation are
                    handled securely by Shopify.
                  </p>
                </div>
              </div>

              <div className="c3d-settings-plan-summary">
                <div>
                  <span>Current plan</span>
                  <strong>{billingLabel}</strong>
                  <small>
                    {data.billing.isTest
                      ? "Development billing mode"
                      : data.billing.active
                        ? "Managed through Shopify"
                        : "Select a plan to continue"}
                  </small>
                </div>
                <span
                  className={`c3d-settings-pill ${data.billing.active ? "is-success" : "is-info"}`}
                >
                  {data.billing.active ? "Active" : "Needs setup"}
                </span>
              </div>

              <div className="c3d-settings-panel-actions">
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

            <section className="c3d-settings-panel" id="resources">
              <div className="c3d-settings-panel-head">
                <div>
                  <span className="c3d-settings-section-kicker">Resources</span>
                  <h3>
                    App links{" "}
                    <HelpTip label="Public app links">
                      These endpoints are intentionally public for legal,
                      health, support, and merchant-access requirements. Admin
                      workspace data remains authenticated.
                    </HelpTip>
                  </h3>
                  <p>Legal, operational, support, and account endpoints.</p>
                </div>
              </div>

              <div className="c3d-settings-resource-grid">
                {resourceLinks.map(([label, category, href]) => (
                  <a href={href} target="_blank" rel="noreferrer" key={label}>
                    <div>
                      <strong>{label}</strong>
                      <small>{category}</small>
                    </div>
                    <span>↗</span>
                  </a>
                ))}
              </div>
            </section>
          </div>

          <NextStepCard
            title="Keep this workspace launch-ready"
            description="Finish onboarding, review runtime health, and export account data before major migrations or support investigations."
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
