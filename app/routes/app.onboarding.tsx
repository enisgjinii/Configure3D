import type {
  ActionFunctionArgs,
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useLoaderData } from "react-router";
import {
  invalidateClientRouteCache,
  loadClientRouteData,
} from "../lib/client-route-cache";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import {
  getBillingState,
  refreshOnboardingState,
} from "../saas/merchant.server";
import {
  invalidateAdminRouteData,
  loadAdminRouteData,
} from "../lib/admin-route-cache.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  const [billingState, snapshotCached] = await Promise.all([
    getBillingState({ billing, shop: session.shop }),
    loadAdminRouteData(
      session.shop,
      "onboarding-snapshot",
      () =>
        Promise.all([
          prisma.merchantAccount.findUnique({ where: { shop: session.shop } }),
          prisma.configuratorProduct.count({ where: { shop: session.shop } }),
          prisma.modelAsset.count({
            where: { configuratorProduct: { shop: session.shop } },
          }),
          prisma.configuratorProduct.count({
            where: { shop: session.shop, activeVersionId: { not: null } },
          }),
        ]),
      30_000,
    ),
  ]);
  const [accountFromSnapshot, products, models, liveProducts] =
    snapshotCached.value;
  const account = accountFromSnapshot ?? billingState.account;
  return {
    account: {
      step: account.onboardingStep,
      complete: Boolean(account.onboardingCompletedAt),
      themeConfirmed: Boolean(account.themeConfirmedAt),
    },
    billingActive: billingState.active,
    plan: billingState.plan?.name ?? null,
    products,
    models,
    liveProducts,
  };
};

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("onboarding", () => serverLoader(), 20_000, 120_000);

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await requireTeamPermission(session, "settings:manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent === "confirm-theme") {
    await prisma.merchantAccount.upsert({
      where: { shop: session.shop },
      create: {
        shop: session.shop,
        themeConfirmedAt: new Date(),
        onboardingStep: 5,
      },
      update: { themeConfirmedAt: new Date(), onboardingStep: 5 },
    });
  }
  if (intent === "reset-theme") {
    await prisma.merchantAccount.updateMany({
      where: { shop: session.shop },
      data: { themeConfirmedAt: null },
    });
  }
  await refreshOnboardingState(session.shop);
  invalidateAdminRouteData(session.shop);
  return Response.json({ ok: true });
};

export default function OnboardingPage() {
  const data = useLoaderData<typeof loader>();
  const steps = [
    {
      n: 1,
      title: "Choose a plan",
      done: data.billingActive,
      detail: data.plan
        ? `${data.plan} active`
        : "Start the 7-day Shopify trial",
      href: "/app/billing",
      action: "Choose plan",
    },
    {
      n: 2,
      title: "Choose a Shopify product",
      done: data.products > 0,
      detail: data.products
        ? `${data.products} configurator product${data.products === 1 ? "" : "s"}`
        : "Pick the first product you want to configure",
      href: "/app",
      action: "Open Studio",
    },
    {
      n: 3,
      title: "Upload and analyze a GLB",
      done: data.models > 0,
      detail: data.models
        ? `${data.models} model asset${data.models === 1 ? "" : "s"} ready`
        : "Upload a GLB and map configurable parts",
      href: "/app",
      action: "Open Studio",
    },
    {
      n: 4,
      title: "Enable the storefront block",
      done: data.account.themeConfirmed,
      detail:
        "Add Configure3D to the intended product template in Shopify Theme Editor",
      href: "https://admin.shopify.com/themes/current/editor",
      action: "Open theme editor",
    },
    {
      n: 5,
      title: "Publish and test checkout",
      done: data.liveProducts > 0,
      detail: data.liveProducts
        ? `${data.liveProducts} live configurator${data.liveProducts === 1 ? "" : "s"}`
        : "Publish the graph, preview storefront, and test cart pricing",
      href: "/app/products",
      action: "Review products",
    },
  ];
  const doneCount = steps.filter((step) => step.done).length;
  const percent = Math.round((doneCount / steps.length) * 100);
  return (
    <s-page heading="Get started" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-standard">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Merchant onboarding</div>
            <h2>Launch your first configurator in under 10 minutes</h2>
            <p>
              Configure3D keeps your progress, so you can leave and continue
              later.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span
              className={`c3d-resource-pill ${percent === 100 ? "is-success" : "is-info"}`}
            >
              {percent}% complete
            </span>
          </div>
        </header>
        <div className="c3d-onboarding-progress">
          <span style={{ width: `${percent}%` }} />
        </div>
        <section className="c3d-resource-card">
          <div className="c3d-onboarding-list">
            {steps.map((step) => (
              <div
                className={`c3d-onboarding-step${step.done ? " is-done" : ""}`}
                key={step.n}
              >
                <span className="c3d-onboarding-number">
                  {step.done ? "✓" : step.n}
                </span>
                <div>
                  <strong>{step.title}</strong>
                  <small>{step.detail}</small>
                </div>
                {step.n === 4 && !step.done ? (
                  <div className="c3d-onboarding-actions">
                    <s-button
                      href={step.href}
                      target="_blank"
                      variant="tertiary"
                    >
                      {step.action}
                    </s-button>
                    <Form
                      method="post"
                      onSubmit={() => invalidateClientRouteCache("onboarding")}
                    >
                      <input
                        type="hidden"
                        name="intent"
                        value="confirm-theme"
                      />
                      <s-button type="submit" variant="primary">
                        I enabled it
                      </s-button>
                    </Form>
                  </div>
                ) : (
                  <s-button
                    href={step.href}
                    target={step.n === 4 ? "_blank" : undefined}
                    variant={step.done ? "tertiary" : "primary"}
                  >
                    {step.done ? "Review" : step.action}
                  </s-button>
                )}
              </div>
            ))}
          </div>
        </section>
        {percent === 100 && (
          <s-banner tone="success">
            <s-paragraph>
              Your store is launch-ready. Continue in Products, Analytics,
              Quotes, or Production.
            </s-paragraph>
          </s-banner>
        )}
      </div>
    </s-page>
  );
}
