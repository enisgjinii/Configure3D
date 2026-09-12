import { HelpTip } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";

type RoadmapItem = {
  title: string;
  description: string;
  impact: "High" | "Medium";
  effort: "Low" | "Medium" | "High";
  tag: string;
  status?: "Live" | "Beta" | "Planned";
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
          "Live IF / AND-OR / THEN canvas with multi-condition actions, enable/disable controls, deterministic conflict diagnostics, and default-state match preview.",
        impact: "High",
        effort: "Medium",
        tag: "Rules",
        status: "Live",
      },
      {
        title: "Automatic model optimizer",
        description:
          "Generate reviewed Shopify-hosted GLB derivatives with Meshopt, selective texture resizing, before/after reports, source preservation, and an explicit runtime apply step.",
        impact: "High",
        effort: "High",
        tag: "3D",
        status: "Beta",
      },
      {
        title: "Guided product setup",
        description:
          "Merchant-first setup with business-goal shortcuts, plain-language Customer Choices, Easy Rules, hidden advanced IDs/paths, live readiness, QA, and publish gates.",
        impact: "High",
        effort: "Medium",
        tag: "Onboarding",
        status: "Live",
      },
      {
        title: "Runtime analytics explorer",
        description:
          "24h/7d/30d explorer with configuration-to-cart funnel, model-load and first-render p50/p95, plus privacy-safe device and network distribution.",
        impact: "High",
        effort: "Medium",
        tag: "Analytics",
        status: "Live",
      },
      {
        title: "Quote workflow v2",
        description:
          "Status lifecycle, expiry, public customer review, Accept/Decline, PDF export, private notes, immutable snapshots, and audited conversion handoff. Draft Order creation remains scope-gated.",
        impact: "Medium",
        effort: "Medium",
        tag: "Sales",
        status: "Beta",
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
        title: "Storefront Decision Lens",
        description:
          "Beta pre-click shopper guidance generated from the canonical Product Graph: price delta, resulting total, required parts, and visibility consequences without a second browser pricing engine.",
        impact: "High",
        effort: "Medium",
        tag: "Decision AI",
        status: "Beta",
      },
      {
        title: "Setup Copilot",
        description:
          "Beta evidence-based assistant that finds unmapped model parts, detected finish slots, missing customer choices, pricing gaps, rule issues, and model risks. Safe mappings are review-and-apply; nothing changes silently.",
        impact: "High",
        effort: "High",
        tag: "Copilot",
        status: "Beta",
      },
      {
        title: "2D personalization canvas",
        description:
          "Beta merchant-defined print areas with millimeter dimensions, bleed and safe margins, text layers, merchant and shopper artwork stored in Shopify Files, live preview, signed direct uploads, safe-area QA, BOM metadata, and SVG production export.",
        impact: "High",
        effort: "High",
        tag: "Personalization",
        status: "Beta",
      },
      {
        title: "AR preview",
        description:
          "Merchant-controlled AR eligibility with iOS Quick Look / WebXR fallback and device-safe runtime delivery.",
        impact: "High",
        effort: "Medium",
        status: "Beta",
        tag: "AR",
      },
      {
        title: "Configurator templates",
        description:
          "Reusable presets for apparel, furniture, pergolas, cabinets, doors, signage, packaging, and configurable kits.",
        impact: "High",
        effort: "Medium",
        tag: "Templates",
        status: "Beta",
      },
      {
        title: "Developer API + webhooks",
        description:
          "Beta scoped read API with hashed revocable keys plus HMAC-signed webhook delivery for draft saves, publishes, quote creation, production generation, and template application.",
        impact: "Medium",
        effort: "High",
        tag: "Platform",
        status: "Beta",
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
          "Beta Shopify-staff RBAC plus fingerprint-bound pricing and publish approval workflows. Owner, Designer, Pricing, Production, and Viewer roles are enforced server-side across critical actions.",
        impact: "High",
        effort: "High",
        tag: "Enterprise",
        status: "Beta",
      },
      {
        title: "Multi-store libraries",
        description:
          "Beta organization libraries with explicit store membership, one-time invite codes, approved finish/template/model/BOM snapshots, physical Shopify Files model copies, provenance, and import audit.",
        impact: "Medium",
        effort: "High",
        tag: "Enterprise",
        status: "Beta",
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

function statusTone(status: RoadmapItem["status"]) {
  if (status === "Live") return "is-success";
  if (status === "Beta") return "is-info";
  return "";
}

export default function RoadmapPage() {
  const allItems = COLUMNS.flatMap((column) => column.items);
  const liveCount = allItems.filter((item) => item.status === "Live").length;
  const betaCount = allItems.filter((item) => item.status === "Beta").length;
  const plannedCount = allItems.length - liveCount - betaCount;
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
      <div className="c3d-resource-page c3d-layout-wide">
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
              {liveCount} capabilities live
            </span>
            <span className="c3d-resource-pill is-info">
              {betaCount} capabilities in beta
            </span>
            <span className="c3d-resource-pill">
              {plannedCount} planned next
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
                      <span className="c3d-roadmap-item-badges">
                        <span
                          className={`c3d-resource-pill ${statusTone(item.status)}`}
                        >
                          {item.status ?? "Planned"}
                        </span>
                        <span className="c3d-resource-pill">{item.tag}</span>
                      </span>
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
          title="Validate approval flows and enterprise operations on real teams"
          description="Templates and the Developer Platform now sit beside Personalization, AR, Decision Lens, Setup Copilot, Optimizer, and Quote v2. The next work is real merchant validation, delivery reliability, then team permissions and multi-store libraries."
          href="/demo"
          action="Preview storefront"
          secondaryHref="/app/products"
          secondaryAction="Test a product"
        />
      </div>
    </s-page>
  );
}
