import type {
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { useLoaderData } from "react-router";
import { loadClientRouteData } from "../lib/client-route-cache";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import { productGraphSchema, type ProductGraph } from "../domain/product-graph";
import { buildBom } from "../saas/bom";
import { dispatchDeveloperWebhook } from "../saas/developer-platform.server";
import { HelpLabel, HelpTip } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import { loadAdminRouteData } from "../lib/admin-route-cache.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const downloadId = url.searchParams.get("download");
  const cached = await loadAdminRouteData(
    session.shop,
    "production",
    () =>
      prisma.configuratorProduct.findMany({
        where: { shop: session.shop },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          title: true,
          activeVersionId: true,
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { graph: true, versionNumber: true },
          },
          activeVersion: { select: { graph: true, versionNumber: true } },
        },
      }),
    30_000,
  );
  const products = cached.value;
  if (downloadId) {
    await requireTeamPermission(session, "production");
    const product = products.find((item) => item.id === downloadId);
    if (!product) throw new Response("Product not found", { status: 404 });
    const source = product.activeVersion ?? product.versions[0];
    if (!source) throw new Response("No product graph", { status: 404 });
    const graph = productGraphSchema.parse(source.graph) as ProductGraph;
    const bom = buildBom(graph);
    await dispatchDeveloperWebhook({
      shop: session.shop,
      eventType: "production.generated",
      payload: {
        productId: product.id,
        title: product.title,
        version: source.versionNumber,
        components: bom.items.length,
        materialSlots: bom.materialSlots.length,
        personalizationZones: bom.personalizationZones.length,
      },
    });
    return new Response(JSON.stringify(bom, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${product.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "configure3d"}-bom.json"`,
      },
    });
  }
  return {
    products: products.map((product) => {
      const source = product.activeVersion ?? product.versions[0];
      if (!source)
        return {
          id: product.id,
          title: product.title,
          live: false,
          version: null,
          items: 0,
          materials: 0,
          attributes: 0,
          personalization: 0,
        };
      const graph = productGraphSchema.parse(source.graph) as ProductGraph;
      const bom = buildBom(graph);
      return {
        id: product.id,
        title: product.title,
        live: Boolean(product.activeVersionId),
        version: source.versionNumber,
        items: bom.items.length,
        materials: bom.materialSlots.length,
        attributes: bom.productionAttributes.length,
        personalization: bom.personalizationZones.length,
      };
    }),
  };
};

export const clientLoader = ({
  request,
  serverLoader,
}: ClientLoaderFunctionArgs) => {
  if (new URL(request.url).searchParams.has("download")) return serverLoader();
  return loadClientRouteData("production", () => serverLoader(), 15000, 90000);
};

export default function ProductionPage() {
  const data = useLoaderData<typeof loader>();
  return (
    <s-page heading="Production & BOM" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-wide">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Manufacturing output</div>
            <h2>Production-ready product structures</h2>
            <p>
              Generate deterministic bills of materials from the same versioned
              Product Graph used by storefront configuration.
            </p>
          </div>
        </header>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Products</div>
              <h3>
                BOM readiness{" "}
                <HelpTip label="BOM readiness">
                  The BOM is generated deterministically from the versioned
                  Product Graph: components, SKUs, material slots, and
                  attributes that have production keys.
                </HelpTip>
              </h3>
            </div>
          </div>
          <div className="c3d-resource-list">
            {data.products.map((product) => (
              <div className="c3d-resource-row" key={product.id}>
                <span className="c3d-resource-row-main">
                  <strong>{product.title}</strong>
                  <small>
                    {product.live
                      ? `Production v${product.version}`
                      : `Draft v${product.version ?? "—"}`}
                  </small>
                </span>
                <span className="c3d-resource-cell">
                  <HelpLabel help="Flattened Product Graph components included in the exported BOM.">
                    Components
                  </HelpLabel>
                  <span>{product.items}</span>
                </span>
                <span className="c3d-resource-cell">
                  <HelpLabel help="Material slots referenced by the configuration and exposed to production output.">
                    Materials
                  </HelpLabel>
                  <span>{product.materials}</span>
                </span>
                <span className="c3d-resource-cell">
                  <HelpLabel help="Attributes with a productionKey. These are the safest fields to map into ERP/CAD/print workflows later.">
                    Production fields
                  </HelpLabel>
                  <span>{product.attributes}</span>
                </span>
                <span className="c3d-resource-cell">
                  <HelpLabel help="2D personalization print areas with millimeter dimensions, safe margins, and layer definitions included in the BOM export.">
                    Print areas
                  </HelpLabel>
                  <span>{product.personalization}</span>
                </span>
                <s-button
                  href={`/app/production?download=${product.id}`}
                  variant="tertiary"
                >
                  Export BOM
                </s-button>
              </div>
            ))}
          </div>
        </section>
        <NextStepCard
          title="Add SKUs and production keys before connecting external systems"
          description="Clean component SKUs and stable production keys make later ERP, CAD, CNC, print, and fulfillment integrations much safer."
          href="/app/products"
          action="Open products"
          secondaryHref="/app/roadmap"
          secondaryAction="See integrations plan"
        />
      </div>
    </s-page>
  );
}
