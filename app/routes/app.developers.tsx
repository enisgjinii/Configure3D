import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import {
  createDeveloperApiKey,
  createDeveloperWebhook,
  DEVELOPER_API_SCOPES,
  DEVELOPER_WEBHOOK_EVENTS,
  testDeveloperWebhookEndpoint,
  type DeveloperApiScope,
  type DeveloperWebhookEvent,
} from "../saas/developer-platform.server";
import { NextStepCard } from "../components/NextStepCard";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await requireTeamPermission(session, "developers:manage");
  const [keys, endpoints, deliveries] = await Promise.all([
    prisma.developerApiKey.findMany({
      where: { shop: session.shop },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        scopes: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
      },
    }),
    prisma.developerWebhookEndpoint.findMany({
      where: { shop: session.shop },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        name: true,
        url: true,
        events: true,
        active: true,
        failureCount: true,
        lastDeliveryAt: true,
        lastStatus: true,
        createdAt: true,
      },
    }),
    prisma.developerWebhookDelivery.findMany({
      where: { endpoint: { shop: session.shop } },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        endpointId: true,
        eventType: true,
        status: true,
        attempts: true,
        responseStatus: true,
        error: true,
        createdAt: true,
        deliveredAt: true,
        endpoint: { select: { name: true } },
      },
    }),
  ]);
  return {
    scopes: DEVELOPER_API_SCOPES,
    events: DEVELOPER_WEBHOOK_EVENTS,
    keys: keys.map((key) => ({
      ...key,
      lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
      revokedAt: key.revokedAt?.toISOString() ?? null,
      createdAt: key.createdAt.toISOString(),
    })),
    endpoints: endpoints.map((endpoint) => ({
      ...endpoint,
      lastDeliveryAt: endpoint.lastDeliveryAt?.toISOString() ?? null,
      createdAt: endpoint.createdAt.toISOString(),
    })),
    deliveries: deliveries.map((delivery) => ({
      ...delivery,
      createdAt: delivery.createdAt.toISOString(),
      deliveredAt: delivery.deliveredAt?.toISOString() ?? null,
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await requireTeamPermission(session, "developers:manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "create-api-key") {
      const scopes = form
        .getAll("scope")
        .map(String)
        .filter((scope): scope is DeveloperApiScope =>
          DEVELOPER_API_SCOPES.includes(scope as DeveloperApiScope),
        );
      const result = await createDeveloperApiKey({
        shop: session.shop,
        name: String(form.get("name") ?? "API key"),
        scopes,
      });
      await prisma.auditLog.create({
        data: {
          shop: session.shop,
          actor: session.shop,
          action: "developer_api_key.created",
          entityType: "DeveloperApiKey",
          entityId: result.record.id,
          after: {
            name: result.record.name,
            keyPrefix: result.record.keyPrefix,
            scopes: result.record.scopes,
          },
        },
      });
      return Response.json({
        ok: true,
        message:
          "API key created. Copy it now; Configure3D will not show it again.",
        apiKey: result.token,
      });
    }
    if (intent === "revoke-api-key") {
      const id = String(form.get("id") ?? "");
      const key = await prisma.developerApiKey.findFirst({
        where: { id, shop: session.shop },
        select: { id: true, name: true, keyPrefix: true, scopes: true },
      });
      if (!key) throw new Error("API key not found.");
      await prisma.$transaction([
        prisma.developerApiKey.update({
          where: { id: key.id },
          data: { revokedAt: new Date() },
        }),
        prisma.auditLog.create({
          data: {
            shop: session.shop,
            actor: session.shop,
            action: "developer_api_key.revoked",
            entityType: "DeveloperApiKey",
            entityId: key.id,
            before: {
              name: key.name,
              keyPrefix: key.keyPrefix,
              scopes: key.scopes,
            },
          },
        }),
      ]);
      return Response.json({
        ok: true,
        message: "API key revoked immediately.",
      });
    }
    if (intent === "create-webhook") {
      const events = form
        .getAll("event")
        .map(String)
        .filter((event): event is DeveloperWebhookEvent =>
          DEVELOPER_WEBHOOK_EVENTS.includes(event as DeveloperWebhookEvent),
        );
      const result = await createDeveloperWebhook({
        shop: session.shop,
        name: String(form.get("name") ?? "Webhook"),
        url: String(form.get("url") ?? ""),
        events,
      });
      await prisma.auditLog.create({
        data: {
          shop: session.shop,
          actor: session.shop,
          action: "developer_webhook.created",
          entityType: "DeveloperWebhookEndpoint",
          entityId: result.endpoint.id,
          after: {
            name: result.endpoint.name,
            url: result.endpoint.url,
            events: result.endpoint.events,
          },
        },
      });
      return Response.json({
        ok: true,
        message:
          "Webhook endpoint created. Copy the signing secret now; it is encrypted at rest and will not be shown again.",
        webhookSecret: result.secret,
      });
    }
    if (intent === "toggle-webhook") {
      const id = String(form.get("id") ?? "");
      const endpoint = await prisma.developerWebhookEndpoint.findFirst({
        where: { id, shop: session.shop },
        select: {
          id: true,
          name: true,
          url: true,
          active: true,
          failureCount: true,
        },
      });
      if (!endpoint) throw new Error("Webhook endpoint not found.");
      await prisma.$transaction([
        prisma.developerWebhookEndpoint.update({
          where: { id: endpoint.id },
          data: {
            active: !endpoint.active,
            ...(!endpoint.active ? { failureCount: 0 } : {}),
          },
        }),
        prisma.auditLog.create({
          data: {
            shop: session.shop,
            actor: session.shop,
            action: endpoint.active
              ? "developer_webhook.paused"
              : "developer_webhook.enabled",
            entityType: "DeveloperWebhookEndpoint",
            entityId: endpoint.id,
            before: {
              active: endpoint.active,
              failureCount: endpoint.failureCount,
            },
            after: { active: !endpoint.active },
          },
        }),
      ]);
      return Response.json({
        ok: true,
        message: endpoint.active ? "Webhook paused." : "Webhook enabled.",
      });
    }
    if (intent === "test-webhook") {
      const id = String(form.get("id") ?? "");
      const result = await testDeveloperWebhookEndpoint({
        shop: session.shop,
        endpointId: id,
      });
      await prisma.auditLog.create({
        data: {
          shop: session.shop,
          actor: session.shop,
          action: "developer_webhook.tested",
          entityType: "DeveloperWebhookEndpoint",
          entityId: id,
          after: {
            status: result.lastStatus,
            failureCount: result.failureCount,
            active: result.active,
          },
        },
      });
      return Response.json({
        ok:
          result.lastStatus !== null &&
          result.lastStatus >= 200 &&
          result.lastStatus < 300,
        message:
          result.lastStatus !== null &&
          result.lastStatus >= 200 &&
          result.lastStatus < 300
            ? `Test delivered successfully (HTTP ${result.lastStatus}).`
            : `Test failed${result.lastStatus ? ` (HTTP ${result.lastStatus})` : ""}. Check the delivery log.`,
      });
    }
    if (intent === "delete-webhook") {
      const id = String(form.get("id") ?? "");
      const endpoint = await prisma.developerWebhookEndpoint.findFirst({
        where: { id, shop: session.shop },
        select: { id: true, name: true, url: true, events: true, active: true },
      });
      if (!endpoint) throw new Error("Webhook endpoint not found.");
      await prisma.$transaction([
        prisma.auditLog.create({
          data: {
            shop: session.shop,
            actor: session.shop,
            action: "developer_webhook.deleted",
            entityType: "DeveloperWebhookEndpoint",
            entityId: endpoint.id,
            before: {
              name: endpoint.name,
              url: endpoint.url,
              events: endpoint.events,
              active: endpoint.active,
            },
          },
        }),
        prisma.developerWebhookEndpoint.delete({
          where: { id: endpoint.id },
        }),
      ]);
      return Response.json({ ok: true, message: "Webhook endpoint deleted." });
    }
    throw new Error("Unsupported developer action.");
  } catch (error) {
    return Response.json(
      {
        ok: false,
        error:
          error instanceof Error ? error.message : "Developer action failed.",
      },
      { status: 400 },
    );
  }
};

export default function DevelopersPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData() as
    | {
        ok: boolean;
        message?: string;
        error?: string;
        apiKey?: string;
        webhookSecret?: string;
      }
    | undefined;
  return (
    <s-page heading="Developers" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-wide">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Platform API</div>
            <h2>Integrate without creating another source of truth</h2>
            <p>
              Scoped read APIs expose published Configure3D data. Signed
              webhooks notify external systems when product drafts, publishes,
              quotes, or production output change.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-success">
              Hashed API keys
            </span>
            <span className="c3d-resource-pill is-info">Signed webhooks</span>
          </div>
        </header>

        {actionData && (
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>{actionData.message ?? actionData.error}</s-paragraph>
            {actionData.apiKey && (
              <div className="c3d-secret-once">
                <strong>API key · shown once</strong>
                <code>{actionData.apiKey}</code>
              </div>
            )}
            {actionData.webhookSecret && (
              <div className="c3d-secret-once">
                <strong>Signing secret · shown once</strong>
                <code>{actionData.webhookSecret}</code>
              </div>
            )}
          </s-banner>
        )}

        <div className="c3d-developer-grid">
          <section className="c3d-resource-card">
            <div className="c3d-resource-card-head">
              <div>
                <div className="c3d-resource-eyebrow">Authentication</div>
                <h3>API keys</h3>
                <p>
                  Bearer keys are hashed before storage and can be revoked
                  immediately.
                </p>
              </div>
            </div>
            <Form
              method="post"
              className="c3d-resource-card-body c3d-developer-form"
            >
              <input type="hidden" name="intent" value="create-api-key" />
              <label className="is-wide">
                <span>Key name</span>
                <input name="name" placeholder="ERP production sync" required />
              </label>
              <fieldset className="is-wide">
                <legend>Scopes</legend>
                {data.scopes.map((scope) => (
                  <label className="c3d-developer-check" key={scope}>
                    <input type="checkbox" name="scope" value={scope} />
                    <span>{scope}</span>
                  </label>
                ))}
              </fieldset>
              <s-button type="submit" variant="primary">
                Create API key
              </s-button>
            </Form>
            <div className="c3d-developer-list">
              {data.keys.map((key) => (
                <div className="c3d-developer-row" key={key.id}>
                  <span>
                    <strong>{key.name}</strong>
                    <small>c3d_live_{key.keyPrefix}_••••••••</small>
                  </span>
                  <span>{key.scopes.join(" · ")}</span>
                  <span
                    className={`c3d-resource-pill ${key.revokedAt ? "" : "is-success"}`}
                  >
                    {key.revokedAt ? "Revoked" : "Active"}
                  </span>
                  {!key.revokedAt && (
                    <Form method="post">
                      <input
                        type="hidden"
                        name="intent"
                        value="revoke-api-key"
                      />
                      <input type="hidden" name="id" value={key.id} />
                      <s-button
                        type="submit"
                        variant="tertiary"
                        tone="critical"
                      >
                        Revoke
                      </s-button>
                    </Form>
                  )}
                </div>
              ))}
              {!data.keys.length && (
                <div className="c3d-resource-empty">No API keys yet.</div>
              )}
            </div>
          </section>

          <section className="c3d-resource-card">
            <div className="c3d-resource-card-head">
              <div>
                <div className="c3d-resource-eyebrow">Events</div>
                <h3>Webhook endpoints</h3>
                <p>
                  HTTPS only. Private, local, reserved, and redirect targets are
                  rejected.
                </p>
              </div>
            </div>
            <Form
              method="post"
              className="c3d-resource-card-body c3d-developer-form"
            >
              <input type="hidden" name="intent" value="create-webhook" />
              <label>
                <span>Name</span>
                <input name="name" placeholder="Production system" required />
              </label>
              <label>
                <span>HTTPS endpoint</span>
                <input
                  name="url"
                  type="url"
                  placeholder="https://example.com/configure3d"
                  required
                />
              </label>
              <fieldset className="is-wide">
                <legend>Events</legend>
                {data.events.map((event) => (
                  <label className="c3d-developer-check" key={event}>
                    <input type="checkbox" name="event" value={event} />
                    <span>{event}</span>
                  </label>
                ))}
              </fieldset>
              <s-button type="submit" variant="primary">
                Add webhook
              </s-button>
            </Form>
            <div className="c3d-developer-list">
              {data.endpoints.map((endpoint) => (
                <div className="c3d-developer-row is-webhook" key={endpoint.id}>
                  <span>
                    <strong>{endpoint.name}</strong>
                    <small>{endpoint.url}</small>
                  </span>
                  <span>{endpoint.events.join(" · ")}</span>
                  <span
                    className={`c3d-resource-pill ${endpoint.active ? "is-success" : ""}`}
                  >
                    {endpoint.active
                      ? endpoint.failureCount
                        ? `Active · ${endpoint.failureCount} failed`
                        : "Active"
                      : endpoint.failureCount >= 5
                        ? "Auto-paused"
                        : "Paused"}
                  </span>
                  <div className="c3d-developer-actions">
                    <Form method="post">
                      <input type="hidden" name="intent" value="test-webhook" />
                      <input type="hidden" name="id" value={endpoint.id} />
                      <s-button type="submit" variant="tertiary">
                        Send test
                      </s-button>
                    </Form>
                    <Form method="post">
                      <input
                        type="hidden"
                        name="intent"
                        value="toggle-webhook"
                      />
                      <input type="hidden" name="id" value={endpoint.id} />
                      <s-button type="submit" variant="tertiary">
                        {endpoint.active ? "Pause" : "Enable"}
                      </s-button>
                    </Form>
                    <Form method="post">
                      <input
                        type="hidden"
                        name="intent"
                        value="delete-webhook"
                      />
                      <input type="hidden" name="id" value={endpoint.id} />
                      <s-button
                        type="submit"
                        variant="tertiary"
                        tone="critical"
                      >
                        Delete
                      </s-button>
                    </Form>
                  </div>
                </div>
              ))}
              {!data.endpoints.length && (
                <div className="c3d-resource-empty">
                  No webhook endpoints yet.
                </div>
              )}
            </div>
          </section>
        </div>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">v1 read API</div>
              <h3>Endpoints & signing</h3>
            </div>
          </div>
          <div className="c3d-api-docs">
            <code>GET /api/v1/products</code>
            <code>GET /api/v1/products/:id</code>
            <code>GET /api/v1/production/:id</code>
            <code>GET /api/v1/quotes</code>
          </div>
          <p className="c3d-developer-note">
            Send <code>Authorization: Bearer c3d_live_…</code>. Webhooks include
            <code>X-Configure3D-Timestamp</code> and
            <code>X-Configure3D-Signature: sha256=…</code>. Verify the HMAC over
            <code>{'timestamp + "." + rawBody'}</code> before processing the
            event.
          </p>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Delivery log</div>
              <h3>Recent webhook attempts</h3>
            </div>
          </div>
          <div className="c3d-developer-list">
            {data.deliveries.map((delivery) => (
              <div className="c3d-developer-row" key={delivery.id}>
                <span>
                  <strong>{delivery.eventType}</strong>
                  <small>{delivery.endpoint.name}</small>
                </span>
                <span>{new Date(delivery.createdAt).toLocaleString()}</span>
                <span
                  className={`c3d-resource-pill ${delivery.status === "DELIVERED" ? "is-success" : ""}`}
                >
                  {delivery.status}
                  {delivery.responseStatus
                    ? ` · ${delivery.responseStatus}`
                    : ""}
                </span>
                <small>
                  {delivery.error ?? `${delivery.attempts} attempt`}
                </small>
              </div>
            ))}
            {!data.deliveries.length && (
              <div className="c3d-resource-empty">
                No webhook deliveries yet.
              </div>
            )}
          </div>
        </section>

        <NextStepCard
          title="Start read-only, then automate only what your external system owns"
          description="Use Product Graph and BOM endpoints as authoritative inputs. Configure3D remains the source of configuration, rule, pricing, personalization, and publish state."
          href="/app/products"
          action="Review products"
          secondaryHref="/app/production"
          secondaryAction="Review production"
        />
      </div>
    </s-page>
  );
}
