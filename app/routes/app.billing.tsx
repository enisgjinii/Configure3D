import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, redirect, useActionData, useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  BILLING_TEST_MODE,
  ensureMerchantAccount,
  getBillingState,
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
  const { billing, session } = await authenticate.admin(request);
  const state = await getBillingState({
    billing,
    shop: session.shop,
  });
  const usage = await prisma.configuratorProduct.count({
    where: { shop: session.shop },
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
    isTest: state.isTest,
    billingError: state.billingError,
    plans: PLAN_KEYS.map((key) => PLANS[key]),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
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
    const origin = new URL(request.url).origin;
    return billing.request({
      plan: billingNameFromPlanKey(planKey),
      isTest: BILLING_TEST_MODE,
      trialDays: 7,
      returnUrl: `${origin}/app/onboarding?billing=confirmed`,
    });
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
      <div className="c3d-resource-page">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">SaaS subscription</div>
            <h2>Choose the plan that fits your catalog</h2>
            <p>
              All plans include a 7-day trial and are billed securely through
              Shopify.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span
              className={`c3d-resource-pill ${data.active ? "is-success" : "is-warning"}`}
            >
              {data.active
                ? (data.subscription?.name ?? "Active")
                : "Plan required"}
            </span>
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
                  Up to <strong>{plan.productLimit}</strong> configurator
                  products.
                </p>
                <ul>
                  {plan.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
                {current ? (
                  <div className="c3d-plan-usage">
                    <span>Usage</span>
                    <strong>
                      {data.usage} / {plan.productLimit}
                    </strong>
                  </div>
                ) : (
                  <Form method="post">
                    <input type="hidden" name="intent" value="subscribe" />
                    <input type="hidden" name="plan" value={plan.key} />
                    <s-button type="submit" variant="primary">
                      Start 7-day trial
                    </s-button>
                  </Form>
                )}
              </section>
            );
          })}
        </div>

        {data.active && (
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
              <Form method="post">
                <input type="hidden" name="intent" value="cancel" />
                <s-button type="submit" tone="critical" variant="tertiary">
                  Cancel subscription
                </s-button>
              </Form>
            </div>
          </section>
        )}
      </div>
    </s-page>
  );
}
