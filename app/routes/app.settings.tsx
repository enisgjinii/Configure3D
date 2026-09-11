import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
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
          nodes {
            id
            handle
            config: metafield(namespace: "configure3d", key: "config") { id }
          }
        }
      }
    `,
  );
  const payload = (await response.json()) as any;
  const products = (payload.data?.products?.nodes ?? []).filter(
    (product: any) => product.handle !== "configure3d-pricing-component",
  );
  const configuredCount = products.filter((product: any) => product.config?.id).length;
  const origin = new URL(request.url).origin;

  return {
    shop: payload.data?.shop ?? null,
    sessionShop: session.shop,
    totalProducts: products.length,
    configuredCount,
    urls: {
      privacy: `${origin}/privacy`,
      terms: `${origin}/terms`,
      support: `${origin}/support`,
      health: `${origin}/health`,
    },
  };
};

export default function Settings() {
  const data = useLoaderData<typeof loader>();

  return (
    <s-page heading="Settings">
      <s-section heading="Store connection">
        <s-paragraph>
          <strong>{data.shop?.name ?? data.sessionShop}</strong> is connected to Configure3D.
        </s-paragraph>
        <s-unordered-list>
          <s-list-item>Store: {data.shop?.myshopifyDomain ?? data.sessionShop}</s-list-item>
          <s-list-item>Currency: {data.shop?.currencyCode ?? "—"}</s-list-item>
          <s-list-item>Products detected: {data.totalProducts}</s-list-item>
          <s-list-item>Products configured: {data.configuredCount}</s-list-item>
        </s-unordered-list>
      </s-section>

      <s-section heading="Storefront setup">
        <s-paragraph>
          Configure3D uses a Shopify Theme App Extension. Add the Configure3D product block to the product template that should display the 3D configurator, then save the theme.
        </s-paragraph>
        <s-unordered-list>
          <s-list-item>Open Online Store → Themes → Customize.</s-list-item>
          <s-list-item>Open a product template.</s-list-item>
          <s-list-item>Add the Configure3D app block inside the product information section.</s-list-item>
          <s-list-item>Save the theme and preview a configured product.</s-list-item>
        </s-unordered-list>
      </s-section>

      <s-section heading="Billing">
        <s-paragraph>
          Configure3D will use Shopify App Pricing for public merchant plans. Billing, trials, upgrades, and downgrades are handled by Shopify rather than custom billing code inside the app.
        </s-paragraph>
        <s-paragraph>
          Development-store testing remains no-charge while the public pricing plans are prepared for distribution.
        </s-paragraph>
      </s-section>

      <s-section heading="Public app links">
        <s-unordered-list>
          <s-list-item><s-link href={data.urls.privacy} target="_blank">Privacy Policy</s-link></s-list-item>
          <s-list-item><s-link href={data.urls.terms} target="_blank">Terms of Service</s-link></s-list-item>
          <s-list-item><s-link href={data.urls.support} target="_blank">Support</s-link></s-list-item>
          <s-list-item><s-link href={data.urls.health} target="_blank">Service health</s-link></s-list-item>
        </s-unordered-list>
      </s-section>

      <s-section slot="aside" heading="Production">
        <s-paragraph>Web app</s-paragraph>
        <s-link href="https://configure3d.vercel.app" target="_blank">configure3d.vercel.app</s-link>
        <s-paragraph>Support</s-paragraph>
        <s-link href="mailto:configurexk@gmail.com">configurexk@gmail.com</s-link>
      </s-section>
    </s-page>
  );
}
