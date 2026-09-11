import { HelpTip } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";

type RoadmapItem = {
  title: string;
  description: string;
  impact: "High" | "Medium";
  effort: "Low" | "Medium" | "High";
  tag: string;
};

const COLUMNS: Array<{
  key: string;
  title: string;
  subtitle: string;
  tone: string;
  items: RoadmapItem[];
}> = [
  {
    key: "now",
    title: "Now",
    subtitle: "Make merchants faster and safer",
    tone: "is-success",
    items: [
      {
        title: "Visual rule builder",
        description:
          "Replace rule forms with a readable IF / AND / THEN canvas, validation, conflict detection, and live preview.",
        impact: "High",
        effort: "Medium",
        tag: "Rules",
      },
      {
        title: "Automatic model optimizer",
        description:
          "Generate reviewed runtime derivatives with geometry compression, texture resizing, and optimization reports while preserving originals.",
        impact: "High",
        effort: "High",
        tag: "3D",
      },
      {
        title: "Guided product setup",
        description:
          "Turn Studio into a task-based setup flow: model → parts → materials → pricing → QA → publish.",
        impact: "High",
        effort: "Medium",
        tag: "Onboarding",
      },
      {
        title: "Runtime analytics explorer",
        description:
          "Add date ranges, per-product funnels, model-load percentiles, device split, and configuration-to-cart conversion.",
        impact: "High",
        effort: "Medium",
        tag: "Analytics",
      },
      {
        title: "Quote workflow v2",
        description:
          "Add quote statuses, branded PDF export, share links, expiry, internal notes, and convert-to-cart/order actions.",
        impact: "Medium",
        effort: "Medium",
        tag: "Sales",
      },
    ],
  },
  {
    key: "next",
    title: "Next",
    subtitle: "Differentiate the platform",
    tone: "is-info",
    items: [
      {
        title: "AI setup copilot",
        description:
          "Suggest components, material slots, rules, option labels, and optimization tasks from deterministic model analysis. Suggestions stay review-only.",
        impact: "High",
        effort: "High",
        tag: "AI",
      },
      {
        title: "2D personalization canvas",
        description:
          "Text, image/logo uploads, safe print zones, layers, alignment, production dimensions, and print-ready export.",
        impact: "High",
        effort: "High",
        tag: "Personalization",
      },
      {
        title: "AR preview",
        description:
          "Merchant-controlled AR eligibility with iOS Quick Look / WebXR fallback and device-safe runtime delivery.",
        impact: "High",
        effort: "Medium",
        tag: "AR",
      },
      {
        title: "Configurator templates",
        description:
          "Reusable presets for apparel, furniture, pergolas, cabinets, doors, signage, packaging, and configurable kits.",
        impact: "High",
        effort: "Medium",
        tag: "Templates",
      },
      {
        title: "Developer API + webhooks",
        description:
          "Signed webhooks and scoped API endpoints for configuration saved, quote created, publish completed, and production payload generated.",
        impact: "Medium",
        effort: "High",
        tag: "Platform",
      },
    ],
  },
  {
    key: "later",
    title: "Later",
    subtitle: "Scale to larger merchants",
    tone: "",
    items: [
      {
        title: "Teams & permissions",
        description:
          "Owner, designer, pricing, production, and read-only roles with approval gates for publish and pricing changes.",
        impact: "High",
        effort: "High",
        tag: "Enterprise",
      },
      {
        title: "Multi-store libraries",
        description:
          "Share approved models, materials, templates, and production definitions across stores and markets.",
        impact: "Medium",
        effort: "High",
        tag: "Enterprise",
      },
      {
        title: "Experiments & conversion tests",
        description:
          "A/B test default camera, option order, presets, and guided flows against conversion and engagement metrics.",
        impact: "Medium",
        effort: "High",
        tag: "Growth",
      },
      {
        title: "Production integrations",
        description:
          "ERP, PIM, CNC/CAD handoff, print-production queues, and fulfillment connectors using the canonical Product Graph/BOM.",
        impact: "High",
        effort: "High",
        tag: "Production",
      },
      {
        title: "Enterprise observability",
        description:
          "Per-store SLOs, runtime error aggregation, model delivery traces, alerting, and configurable retention/export policies.",
        impact: "Medium",
        effort: "High",
        tag: "Operations",
      },
    ],
  },
];

function effortTone(effort: RoadmapItem["effort"]) {
  if (effort === "Low") return "is-high";
  if (effort === "Medium") return "is-medium";
  return "is-low";
}

export default function RoadmapPage() {
  return (
    <s-page heading="Roadmap" inlineSize="large">
      <s-button
        slot="secondary-actions"
        href="/support"
        target="_blank"
        variant="tertiary"
      >
        Request a feature
      </s-button>
      <div className="c3d-resource-page">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Product direction</div>
            <h2>
              What we build next
              <HelpTip label="Roadmap priorities">
                Priorities favor merchant activation, storefront conversion,
                production value, and defensible platform capabilities. Dates
                are intentionally not promised here.
              </HelpTip>
            </h2>
            <p>
              A practical plan for moving Configure3D from a strong Shopify
              configurator into a full AI-assisted product configuration
              platform.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-success">
              Foundation live
            </span>
            <span className="c3d-resource-pill is-info">
              15 planned capabilities
            </span>
          </div>
        </header>

        <div className="c3d-context-note">
          <span className="c3d-context-note-icon">i</span>
          <span>
            <strong>Roadmap rule:</strong> AI suggestions never silently change
            a merchant product. Deterministic analysis stays the source of
            evidence, and merchants review suggested changes before applying
            them.
          </span>
        </div>

        <div className="c3d-roadmap-grid">
          {COLUMNS.map((column) => (
            <section className="c3d-roadmap-column" key={column.key}>
              <div className="c3d-roadmap-column-head">
                <div>
                  <strong>{column.title}</strong>
                  <small>{column.subtitle}</small>
                </div>
                <span className={`c3d-resource-pill ${column.tone}`}>
                  {column.items.length} items
                </span>
              </div>
              <div className="c3d-roadmap-list">
                {column.items.map((item) => (
                  <article className="c3d-roadmap-item" key={item.title}>
                    <div className="c3d-roadmap-item-head">
                      <strong>{item.title}</strong>
                      <span className="c3d-resource-pill">{item.tag}</span>
                    </div>
                    <p>{item.description}</p>
                    <div className="c3d-roadmap-meta">
                      <span
                        className={`c3d-roadmap-score ${item.impact === "High" ? "is-high" : "is-medium"}`}
                      >
                        {item.impact} impact
                      </span>
                      <span
                        className={`c3d-roadmap-score ${effortTone(item.effort)}`}
                      >
                        {item.effort} effort
                      </span>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>

        <NextStepCard
          eyebrow="Current priority"
          title="Ship visual rules + model optimization before adding more surface area"
          description="Those two capabilities improve merchant setup speed, storefront performance, and the technical moat at the same time."
          href="/app/health"
          action="Review current health"
          secondaryHref="/app/performance"
          secondaryAction="Check performance"
        />
      </div>
    </s-page>
  );
}
