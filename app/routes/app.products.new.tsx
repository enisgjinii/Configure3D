import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import {
  getOrCreateConfiguratorProduct,
  legacyConfigToGraph,
  productGraphSchema,
  type ProductGraph,
} from "../domain/product-graph";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  await requireTeamPermission(session, "design");
  const url = new URL(request.url);
  const shopifyProductId = url.searchParams.get("shopifyProductId");
  if (!shopifyProductId) return redirect("/app");

  const response = await admin.graphql(
    `#graphql
      query Configure3DWorkspaceBootstrap($id: ID!) {
        shop { currencyCode }
        node(id: $id) {
          ... on Product {
            id
            title
            handle
            legacyConfig: metafield(namespace: "configure3d", key: "config") { jsonValue }
            productGraph: metafield(namespace: "configure3d", key: "product_graph") { jsonValue }
            modelUrl: metafield(namespace: "configure3d", key: "model_url") { value }
          }
        }
      }
    `,
    { variables: { id: shopifyProductId } },
  );
  const payload = (await response.json()) as any;
  const product = payload.data?.node;
  if (!product?.id)
    throw new Response("Shopify product not found", { status: 404 });
  const currency = payload.data?.shop?.currencyCode ?? "USD";
  const storedGraph = productGraphSchema.safeParse(
    product.productGraph?.jsonValue,
  );
  const initialGraph = storedGraph.success
    ? (storedGraph.data as ProductGraph)
    : legacyConfigToGraph({
        productId: product.id,
        productName: product.title,
        currency,
        modelUrl: product.modelUrl?.value ?? null,
        config: product.legacyConfig?.jsonValue ?? null,
      });

  const configured = await getOrCreateConfiguratorProduct({
    shop: session.shop,
    shopifyProductId: product.id,
    shopifyHandle: product.handle,
    title: product.title,
    initialGraph,
    actor: session.shop,
  });
  return redirect(`/app/products/${configured.id}`);
};
