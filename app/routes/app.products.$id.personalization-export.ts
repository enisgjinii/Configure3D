import type { LoaderFunctionArgs } from "react-router";
import { renderPersonalizationSvg } from "@configure3d/core/personalization";
import { productGraphSchema, type ProductGraph } from "../domain/product-graph";
import {
  getConfiguratorProductForShop,
  latestDraft,
} from "../domain/product-graph/repository.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";

async function embedShopifyAsset(url: string) {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const allowed =
    parsed.protocol === "https:" &&
    (parsed.hostname === "cdn.shopify.com" ||
      parsed.hostname.endsWith(".shopifycdn.com"));
  if (!allowed) return null;
  const response = await fetch(parsed, { redirect: "follow" });
  if (!response.ok) return null;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.startsWith("image/")) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > 8 * 1024 * 1024) return null;
  return `data:${contentType};base64,${Buffer.from(bytes).toString("base64")}`;
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await requireTeamPermission(session, "production");
  const productId = params.id;
  if (!productId) throw new Response("Missing product ID", { status: 400 });
  const product = await getConfiguratorProductForShop(productId, session.shop);
  if (!product) throw new Response("Product not found", { status: 404 });
  const source =
    latestDraft(product) ?? product.activeVersion ?? product.versions[0];
  if (!source) throw new Response("No product graph", { status: 404 });
  const graph = productGraphSchema.parse(source.graph) as ProductGraph;
  const url = new URL(request.url);
  const zoneId = url.searchParams.get("zone") ?? "";
  const includeGuides = url.searchParams.get("guides") === "1";
  const zone = graph.personalization?.zones.find((item) => item.id === zoneId);
  if (!zone) throw new Response("Print area not found", { status: 404 });

  const embeddedAssets: Record<string, string> = {};
  await Promise.all(
    zone.layers
      .filter((layer) => layer.type === "image")
      .map(async (layer) => {
        if (layer.type !== "image") return;
        const embedded = await embedShopifyAsset(layer.sourceUrl);
        if (embedded) embeddedAssets[layer.id] = embedded;
      }),
  );
  const svg = renderPersonalizationSvg(zone, {
    includeGuides,
    embeddedAssets,
  });
  const filename =
    `${product.title}-${zone.name}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "configure3d-print-area";
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}.svg"`,
      "Cache-Control": "private, no-store",
    },
  });
};
