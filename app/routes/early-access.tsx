import type { MetaFunction } from "react-router";
import { Link } from "react-router";
import "../sales.css";

export const meta: MetaFunction = () => [
  { title: "Configure3D Early Access | Shopify Product Configuration" },
  {
    name: "description",
    content:
      "Launch complex customizable Shopify products with 3D configuration, live pricing, personalization, saved configurations, quotes, and production outputs.",
  },
];

const useCases = [
  {
    title: "Pergolas & outdoor living",
    copy: "Configure size, roof systems, finishes, accessories, lighting, and rule-based pricing.",
  },
  {
    title: "Cabinets & furniture",
    copy: "Let shoppers choose dimensions, finishes, hardware, modules, and premium upgrades visually.",
  },
  {
    title: "Apparel & uniforms",
    copy: "Combine product choices with names, numbers, artwork, print areas, and versioned production output.",
  },
  {
    title: "Doors, windows & glass",
    copy: "Model complex variants, dependencies, finishes, opening directions, and quote-ready configurations.",
  },
  {
    title: "Signage & packaging",
    copy: "Preview sizes, finishes, lighting, text, artwork, and production-safe personalization zones.",
  },
  {
    title: "Made-to-order products",
    copy: "Use rules, pricing, saved states, quotes, BOM snapshots, and approvals for products that outgrow normal variants.",
  },
];

const plans = [
  {
    name: "Starter",
    price: "$49",
    note: "For launching the first few configurable products.",
    items: [
      "3 configurator products",
      "500 saved configurations",
      "30-day analytics",
      "7-day Shopify trial",
    ],
  },
  {
    name: "Growth",
    price: "$99",
    note: "For stores turning configuration into a repeatable sales workflow.",
    featured: true,
    items: [
      "15 configurator products",
      "5,000 saved configurations",
      "Quotes + production workflows",
      "180-day analytics",
    ],
  },
  {
    name: "Scale",
    price: "$299",
    note: "For larger catalogs and higher-volume configurable commerce.",
    items: [
      "100 configurator products",
      "50,000 saved configurations",
      "Advanced production workflows",
      "2-year analytics",
    ],
  },
];

export default function EarlyAccess() {
  return (
    <main className="c3d-sales-page">
      <header className="c3d-sales-nav">
        <Link to="/early-access" className="c3d-sales-brand">
          Configure3D
        </Link>
        <nav aria-label="Early access navigation">
          <a href="#use-cases">Use cases</a>
          <a href="#pricing">Pricing</a>
          <Link to="/demo">Live demo</Link>
          <a
            className="c3d-sales-nav-cta"
            href="mailto:configurexk@gmail.com?subject=Configure3D%20Early%20Access"
          >
            Get early access
          </a>
        </nav>
      </header>

      <section className="c3d-sales-hero">
        <div className="c3d-sales-hero-copy">
          <span className="c3d-sales-pill">Early access · Shopify</span>
          <h1>Sell products that are too complex for normal variants.</h1>
          <p>
            Configure3D combines 3D product configuration, customer choices,
            live pricing, personalization, saved configurations, quotes, and
            production outputs in one Shopify-native workflow.
          </p>
          <div className="c3d-sales-actions">
            <a
              className="c3d-sales-primary"
              href="mailto:configurexk@gmail.com?subject=Configure3D%20Early%20Access&body=Store%20URL%3A%0AProduct%20type%3A%0AWhat%20customers%20need%20to%20configure%3A"
            >
              Talk about your product
            </a>
            <Link className="c3d-sales-secondary" to="/demo">
              Try the live runtime
            </Link>
          </div>
          <div className="c3d-sales-trust-row">
            <span>Shopify-native billing</span>
            <span>Theme App Extension</span>
            <span>Authoritative cart pricing</span>
            <span>Versioned product graph</span>
          </div>
        </div>
        <aside className="c3d-sales-proof">
          <span className="c3d-sales-proof-kicker">What you get</span>
          <strong>From product setup to production handoff.</strong>
          <div className="c3d-sales-proof-grid">
            <div>
              <b>01</b>
              <span>Upload & analyze the model</span>
            </div>
            <div>
              <b>02</b>
              <span>Create shopper choices</span>
            </div>
            <div>
              <b>03</b>
              <span>Connect rules & pricing</span>
            </div>
            <div>
              <b>04</b>
              <span>Publish to the storefront</span>
            </div>
            <div>
              <b>05</b>
              <span>Save, quote & configure</span>
            </div>
            <div>
              <b>06</b>
              <span>Export production output</span>
            </div>
          </div>
        </aside>
      </section>

      <section className="c3d-sales-section" id="use-cases">
        <div className="c3d-sales-section-head">
          <span>Best fit</span>
          <h2>
            Built for products where configuration changes what gets made.
          </h2>
          <p>
            Start with a guided implementation, then keep the workflow inside
            Shopify.
          </p>
        </div>
        <div className="c3d-sales-use-grid">
          {useCases.map((item, index) => (
            <article key={item.title}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <h3>{item.title}</h3>
              <p>{item.copy}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="c3d-sales-section c3d-sales-product-section">
        <div className="c3d-sales-section-head">
          <span>Why Configure3D</span>
          <h2>One system instead of a 3D viewer plus disconnected apps.</h2>
        </div>
        <div className="c3d-sales-capabilities">
          <div>
            <strong>Configuration</strong>
            <p>
              3D parts, finishes, customer choices, dependencies, rules, live
              pricing, presets, and templates.
            </p>
          </div>
          <div>
            <strong>Personalization</strong>
            <p>
              Text, approved artwork, shopper artwork slots, print areas, safe
              zones, and SVG production export.
            </p>
          </div>
          <div>
            <strong>Commerce</strong>
            <p>
              Shopify products, authoritative Cart Transform pricing, saved
              states, quotes, and publish/version controls.
            </p>
          </div>
          <div>
            <strong>Operations</strong>
            <p>
              Model health, analytics, production/BOM snapshots, teams,
              approvals, audit logs, API, and signed webhooks.
            </p>
          </div>
        </div>
      </section>

      <section className="c3d-sales-section" id="pricing">
        <div className="c3d-sales-section-head">
          <span>Pricing</span>
          <h2>
            Start with the app. Add implementation help only if you need it.
          </h2>
          <p>
            App subscriptions are approved and managed through Shopify. Optional
            implementation services are quoted separately.
          </p>
        </div>
        <div className="c3d-sales-pricing-grid">
          {plans.map((plan) => (
            <article
              key={plan.name}
              className={plan.featured ? "is-featured" : ""}
            >
              {plan.featured ? (
                <span className="c3d-sales-plan-badge">Most popular</span>
              ) : null}
              <h3>{plan.name}</h3>
              <div className="c3d-sales-price">
                <strong>{plan.price}</strong>
                <span>/month</span>
              </div>
              <p>{plan.note}</p>
              <ul>
                {plan.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
        <div className="c3d-sales-service-card">
          <div>
            <span>Optional implementation service</span>
            <h3>Want us to build the first configurator with you?</h3>
            <p>
              Guided setup for product modeling, rules, pricing,
              personalization, QA, publishing, and storefront validation.
            </p>
          </div>
          <div className="c3d-sales-service-price">
            <strong>From $750</strong>
            <span>One-time, scope dependent</span>
            <a href="mailto:configurexk@gmail.com?subject=Configure3D%20Implementation%20Quote">
              Request implementation quote
            </a>
          </div>
        </div>
      </section>

      <section className="c3d-sales-cta">
        <span>Early access</span>
        <h2>Send one product. We&apos;ll tell you if Configure3D is a fit.</h2>
        <p>
          Include your Shopify store, product URL, and the choices customers
          need to make.
        </p>
        <div className="c3d-sales-actions">
          <a
            className="c3d-sales-primary"
            href="mailto:configurexk@gmail.com?subject=Configure3D%20Product%20Review"
          >
            Send a product
          </a>
          <Link className="c3d-sales-secondary" to="/demo">
            Open live demo
          </Link>
        </div>
      </section>

      <footer className="c3d-sales-footer">
        <strong>Configure3D</strong>
        <div>
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/support">Support</Link>
          <Link to="/demo">Demo</Link>
        </div>
      </footer>
    </main>
  );
}
