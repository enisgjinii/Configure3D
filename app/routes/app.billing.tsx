import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, redirect, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import prisma from "../db.server";
import { invalidateClientRouteCache } from "../lib/client-route-cache";
import { HelpLabel, HelpTip } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import {
  BILLING_TEST_MODE,
  ensureMerchantAccount,
  getBillingState,
  hasDevelopmentBillingAccess,
} from "../saas/merchant.server";
import {
  billingNameFromPlanKey,
  PLAN_KEYS,
  PLANS,
  type PlanKey,
} from "../saas/plans";

function validPlan(value: string): value is PlanKey {
  return PLAN_KEYS.includes(value as PlanKey);
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const startedAt = performance.now();
  const { billing, session } = await authenticate.admin(request);
  console.info("[billing-loader] authenticated", {
    shop: session.shop,
    ms: Math.round(performance.now() - startedAt),
  });

  await requireTeamPermission(session, "billing:manage");
  console.info("[billing-loader] permission-ok", {
    shop: session.shop,
    ms: Math.round(performance.now() - startedAt),
  });

  const statePromise = getBillingState({ billing, shop: session.shop }).then(
    (state) => {
      console.info("[billing-loader] state-ok", {
        shop: session.shop,
        ms: Math.round(performance.now() - startedAt),
        developmentAccessAvailable: state.developmentAccessAvailable,
      });
      return state;
    },
  );
  const usagePromise = prisma.configuratorProduct
    .count({ where: { shop: session.shop } })
    .then((value) => {
      console.info("[billing-loader] product-usage-ok", {
        shop: session.shop,
        ms: Math.round(performance.now() - startedAt),
      });
      return value;
    });
  const savedUsagePromise = prisma.savedConfiguration
    .count({ where: { shop: session.shop } })
    .then((value) => {
      console.info("[billing-loader] saved-usage-ok", {
        shop: session.shop,
        ms: Math.round(performance.now() - startedAt),
      });
      return value;
    });
  const [state, usage, savedConfigurationUsage] = await Promise.all([
    statePromise,
    usagePromise,
    savedUsagePromise,
  ]);
  console.info("[billing-loader] complete", {
    shop: session.shop,
    ms: Math.round(performance.now() - startedAt),
  });
  return {
    active: state.active,
    planKey: state.planKey,
    subscription: state.subscription
      ? {
          id: state.subscription.id,
          name: state.subscription.name,
          status: state.subscription.status,
          trialDays: state.subscription.trialDays ?? null,
          currentPeriodEnd: state.subscription.currentPeriodEnd ?? null,
        }
      : null,
    usage,
    savedConfigurationUsage,
    isTest: state.isTest,
    billingError: state.billingError,
    developmentAccess: state.developmentAccess,
    developmentAccessAvailable: state.developmentAccessAvailable,
    plans: PLAN_KEYS.map((key) => PLANS[key]),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  await requireTeamPermission(session, "billing:manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  await ensureMerchantAccount({ shop: session.shop });

  if (intent === "subscribe") {
    const planKey = String(form.get("plan") ?? "");
    if (!validPlan(planKey)) {
      return Response.json(
        { ok: false, error: "Choose a valid plan." },
        { status: 400 },
      );
    }
    await prisma.merchantAccount.update({
      where: { shop: session.shop },
      data: { planKey },
    });

    if (hasDevelopmentBillingAccess(session.shop)) {
      await prisma.auditLog.create({
        data: {
          shop: session.shop,
          actor: session.shop,
          action: "billing.development_plan_selected",
          entityType: "MerchantAccount",
          entityId: session.shop,
          after: { planKey, billingName: billingNameFromPlanKey(planKey) },
        },
      });
      return redirect("/app/onboarding?billing=development");
    }

    const origin = new URL(request.url).origin;
    try {
      return billing.request({
        plan: billingNameFromPlanKey(planKey),
        isTest: BILLING_TEST_MODE,
        trialDays: 7,
        returnUrl: `${origin}/app/onboarding?billing=confirmed`,
      });
    } catch (caught) {
      const message =
        caught instanceof Error
          ? caught.message
          : "Shopify billing request failed.";
      const publicDistributionError =
        message.includes("public distribution") ||
        JSON.stringify(caught).includes("public distribution");
      return Response.json(
        {
          ok: false,
          error: publicDistributionError
            ? "Shopify Billing is not available until this app is switched to Public distribution in the Shopify Dev Dashboard."
            : message,
        },
        { status: 400 },
      );
    }
  }

  if (intent === "cancel") {
    const state = await getBillingState({
      billing,
      shop: session.shop,
    });
    if (!state.subscription?.id) {
      return Response.json(
        { ok: false, error: "No active subscription found." },
        { status: 404 },
      );
    }
    await billing.cancel({
      subscriptionId: state.subscription.id,
      isTest: BILLING_TEST_MODE,
      prorate: true,
    });
    await prisma.merchantAccount.update({
      where: { shop: session.shop },
      data: { planKey: null },
    });
    return redirect("/app/billing?cancelled=1");
  }

  return Response.json(
    { ok: false, error: "Unknown billing action." },
    { status: 400 },
  );
};

export default function BillingPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>() as
    { error?: string } | undefined;
  return (
    <s-page heading="Billing & plans" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-standard">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">SaaS subscription</div>
            <h2>
              Choose the plan that fits your catalog{" "}
              <HelpTip label="Plan selection">
                Plan limits apply to published configurator products.
                Development access on an approved dev store creates no Shopify
                charge.
              </HelpTip>
            </h2>
            <p>
              {data.developmentAccessAvailable
                ? "This development store can select a plan without creating a Shopify charge. Public merchants use Shopify Billing with a 7-day trial."
                : "All plans include a 7-day trial and are billed securely through Shopify."}
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span
              className={`c3d-resource-pill ${data.active ? "is-success" : "is-warning"}`}
            >
              {data.active
                ? data.developmentAccess
                  ? `${data.plans.find((plan) => plan.key === data.planKey)?.name ?? "Plan"} · development`
                  : (data.subscription?.name ?? "Active")
                : "Plan required"}
            </span>
            {data.developmentAccessAvailable && (
              <span className="c3d-resource-pill is-info">
                Development store
              </span>
            )}
            {data.isTest && (
              <span className="c3d-resource-pill is-info">Test billing</span>
            )}
          </div>
        </header>

        {(actionData?.error || data.billingError) && (
          <s-banner tone="critical">
            <s-paragraph>{actionData?.error ?? data.billingError}</s-paragraph>
          </s-banner>
        )}

        <div className="c3d-plan-grid">
          {data.plans.map((plan) => {
            const current = data.planKey === plan.key && data.active;
            return (
              <section
                className={`c3d-plan-card${current ? " is-current" : ""}`}
                key={plan.key}
              >
                <div className="c3d-plan-head">
                  <div>
                    <span>{plan.name}</span>
                    <strong>
                      ${plan.monthlyUsd}
                      <small>/month</small>
                    </strong>
                  </div>
                  {current && (
                    <span className="c3d-resource-pill is-success">
                      Current plan
                    </span>
                  )}
                </div>
                <p>
                  <HelpLabel help="The product limit counts Configure3D-enabled products in this store. Existing configured products remain accessible when you reach the limit.">
                    Up to <strong>{plan.productLimit}</strong> configurator
                    products
                  </HelpLabel>
                  .
                </p>
                <ul>
                  {plan.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
                {current ? (
                  <div className="c3d-plan-usage">
                    <span>Catalog usage</span>
                    <strong>
                      {data.usage} / {plan.productLimit} products
                    </strong>
                    <span>Saved configurations</span>
                    <strong>
                      {data.savedConfigurationUsage.toLocaleString()} /{" "}
                      {plan.savedConfigurationLimit.toLocaleString()}
                    </strong>
                  </div>
                ) : (
                  <Form
                    method="post"
                    onSubmit={() => invalidateClientRouteCache()}
                  >
                    <input type="hidden" name="intent" value="subscribe" />
                    <input type="hidden" name="plan" value={plan.key} />
                    <s-button type="submit" variant="primary">
                      {data.developmentAccessAvailable
                        ? `Use ${plan.name} in development`
                        : "Start 7-day trial"}
                    </s-button>
                  </Form>
                )}
              </section>
            );
          })}
        </div>

        {data.active && !data.developmentAccess && (
          <section className="c3d-resource-card">
            <div className="c3d-resource-card-head">
              <div>
                <div className="c3d-resource-eyebrow">Subscription</div>
                <h3>Manage subscription</h3>
                <p>
                  {data.subscription?.status ?? "ACTIVE"}
                  {data.subscription?.currentPeriodEnd
                    ? ` · renews ${new Date(data.subscription.currentPeriodEnd).toLocaleDateString()}`
                    : ""}
                </p>
              </div>
              <Form method="post" onSubmit={() => invalidateClientRouteCache()}>
                <input type="hidden" name="intent" value="cancel" />
                <s-button type="submit" tone="critical" variant="tertiary">
                  Cancel subscription
                </s-button>
              </Form>
            </div>
          </section>
        )}

        <NextStepCard
          title={
            data.active
              ? "Continue merchant setup"
              : "Choose a plan before publishing"
          }
          description={
            data.active
              ? "Your plan is ready. Finish storefront setup, publish a product, then verify cart pricing from the onboarding checklist."
              : "You can explore the app without a charge, but production publishing is gated until a plan is active."
          }
          href={data.active ? "/app/onboarding" : "/app/roadmap"}
          action={data.active ? "Continue onboarding" : "See product roadmap"}
          secondaryHref="/support"
          secondaryAction="Billing help"
        />

        {data.developmentAccess && (
          <s-banner tone="info">
            <s-paragraph>
              Development access is active for this store. No Shopify charge was
              created. Switch the app to Public distribution before onboarding
              paying merchants.
            </s-paragraph>
          </s-banner>
        )}
      </div>
    </s-page>
  );
}
