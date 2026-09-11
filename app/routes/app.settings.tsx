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
  const configuredRate = data.totalProducts ? Math.round((data.configuredCount / data.totalProducts) * 100) : 0;

  return (
    <s-page heading="Settings">
      <s-badge slot="accessory" tone="success">Production</s-badge>
      <s-button slot="secondary-actions" href="/demo" target="auto" variant="tertiary">Live demo</s-button>

      <s-section heading="Store connection">
        <s-grid gridTemplateColumns="@container (inline-size <= 620px) 1fr, repeat(3, minmax(0, 1fr))" gap="base">
          <s-box padding="base" background="subdued" borderRadius="base">
            <s-grid gap="small-100">
              <s-text color="subdued">Store</s-text>
              <s-text type="strong">{data.shop?.name ?? data.sessionShop}</s-text>
              <s-text color="subdued">{data.shop?.myshopifyDomain ?? data.sessionShop}</s-text>
            </s-grid>
          </s-box>
          <s-box padding="base" background="subdued" borderRadius="base">
            <s-grid gap="small-100">
              <s-text color="subdued">Configured products</s-text>
              <s-heading>{data.configuredCount} / {data.totalProducts}</s-heading>
              <s-badge tone={configuredRate ? "success" : "info"}>{configuredRate}% configured</s-badge>
            </s-grid>
          </s-box>
          <s-box padding="base" background="subdued" borderRadius="base">
            <s-grid gap="small-100">
              <s-text color="subdued">Store currency</s-text>
              <s-heading>{data.shop?.currencyCode ?? "—"}</s-heading>
              <s-badge tone="success">Connected</s-badge>
            </s-grid>
          </s-box>
        </s-grid>
      </s-section>

      <s-section heading="Storefront setup">
        <s-stack gap="base">
          <s-paragraph>Configure3D uses a Theme App Extension, so merchants add it without editing theme code.</s-paragraph>
          <s-grid gap="small-200">
            {[
              ["1", "Configure product", "Choose a Shopify product, upload a GLB, set parts and prices, then publish."],
              ["2", "Open theme editor", "Go to Online Store → Themes → Customize and open the product template."],
              ["3", "Add Configure3D block", "Add the Configure3D app block inside the product information section."],
              ["4", "Save and test", "Save the theme, open the product page, configure it, and verify cart pricing."],
            ].map(([step, title, detail]) => (
              <s-box key={step} padding="base" border="base" borderRadius="base">
                <s-grid gridTemplateColumns="auto 1fr" gap="base" alignItems="start">
                  <s-badge tone="success">{step}</s-badge>
                  <s-grid gap="small-100">
                    <s-text type="strong">{title}</s-text>
                    <s-text color="subdued">{detail}</s-text>
                  </s-grid>
                </s-grid>
              </s-box>
            ))}
          </s-grid>
          <s-stack direction="inline" gap="small-200">
            <s-button href="/app" variant="primary">Open configurator</s-button>
            <s-button href="/demo" target="auto" variant="tertiary" tone="neutral">Open live demo</s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading="3D performance defaults">
        <s-grid gridTemplateColumns="@container (inline-size <= 620px) 1fr, repeat(3, minmax(0, 1fr))" gap="base">
          <s-box padding="base" background="subdued" borderRadius="base">
            <s-grid gap="small-100"><s-text color="subdued">Ideal download</s-text><s-heading>&lt; 5 MB</s-heading><s-text color="subdued">Fast mobile start</s-text></s-grid>
          </s-box>
          <s-box padding="base" background="subdued" borderRadius="base">
            <s-grid gap="small-100"><s-text color="subdued">Recommended geometry</s-text><s-heading>&lt; 200k</s-heading><s-text color="subdued">Triangles per product</s-text></s-grid>
          </s-box>
          <s-box padding="base" background="subdued" borderRadius="base">
            <s-grid gap="small-100"><s-text color="subdued">Runtime behavior</s-text><s-heading>Lazy</s-heading><s-text color="subdued">Pauses off-screen</s-text></s-grid>
          </s-box>
        </s-grid>
        <s-box paddingBlockStart="base">
          <s-paragraph>The configurator automatically uses adaptive pixel ratio, lazy viewport initialization, Meshopt support, browser caching, and pauses WebGL rendering when the viewer or tab is not visible.</s-paragraph>
        </s-box>
      </s-section>

      <s-section heading="Billing">
        <s-stack gap="small-200">
          <s-paragraph>Public merchant plans will use Shopify App Pricing. Trials, upgrades, downgrades, and billing approval stay inside Shopify.</s-paragraph>
          <s-badge tone="info">Development store · no charge</s-badge>
        </s-stack>
      </s-section>

      <s-section heading="Public app links">
        <s-stack gap="small-200">
          <s-link href={data.urls.privacy} target="auto">Privacy Policy</s-link>
          <s-link href={data.urls.terms} target="auto">Terms of Service</s-link>
          <s-link href={data.urls.support} target="auto">Support</s-link>
          <s-link href={data.urls.health} target="auto">Service health</s-link>
          <s-link href="https://configure3d.vercel.app/demo" target="auto">Public live demo</s-link>
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="Production">
        <s-stack gap="small-200">
          <s-badge tone="success">Live</s-badge>
          <s-link href="https://configure3d.vercel.app" target="auto">configure3d.vercel.app</s-link>
          <s-text color="subdued">Support</s-text>
          <s-link href="mailto:configurexk@gmail.com">configurexk@gmail.com</s-link>
        </s-stack>
      </s-section>
    </s-page>
  );
}
