import type {
  ActionFunctionArgs,
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { Form, Link, useLoaderData } from "react-router";
import {
  invalidateClientRouteCache,
  loadClientRouteData,
} from "../lib/client-route-cache";
import prisma from "../db.server";
import { planFromKey } from "../saas/plans";
import { authenticate } from "../shopify.server";
import {
  invalidateAdminRouteData,
  loadAdminRouteData,
} from "../lib/admin-route-cache.server";
import { requireTeamPermission } from "../saas/team.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cached = await loadAdminRouteData(
    session.shop,
    "configurations",
    () =>
      prisma.savedConfiguration.findMany({
        where: { shop: session.shop },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          publicId: true,
          createdAt: true,
          updatedAt: true,
          expiresAt: true,
          pricing: true,
          configuratorProduct: { select: { id: true, title: true } },
          version: { select: { versionNumber: true, stage: true } },
        },
      }),
    60_000,
  );
  const configurations = cached.value;
  const [total, account] = await Promise.all([
    prisma.savedConfiguration.count({ where: { shop: session.shop } }),
    prisma.merchantAccount.findUnique({
      where: { shop: session.shop },
      select: { planKey: true },
    }),
  ]);
  const plan = planFromKey(account?.planKey);
  return {
    total,
    limit: plan?.savedConfigurationLimit ?? null,
    configurations: configurations.map((item) => ({
      ...item,
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
      expiresAt: item.expiresAt?.toISOString() ?? null,
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const member = await requireTeamPermission(session, "settings:manage");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  if (intent !== "delete") {
    return Response.json(
      { ok: false, error: "Unknown configuration action." },
      { status: 400 },
    );
  }
  const id = String(form.get("id") ?? "").trim();
  if (!id)
    return Response.json(
      { ok: false, error: "Missing configuration." },
      { status: 400 },
    );
  const existing = await prisma.savedConfiguration.findFirst({
    where: { id, shop: session.shop },
    select: { id: true, publicId: true, configuratorProductId: true },
  });
  if (!existing)
    return Response.json(
      { ok: false, error: "Saved configuration not found." },
      { status: 404 },
    );
  await prisma.$transaction([
    prisma.savedConfiguration.delete({ where: { id: existing.id } }),
    prisma.auditLog.create({
      data: {
        shop: session.shop,
        actor: member.email ?? member.shopifyUserId,
        action: "configuration.deleted",
        entityType: "SavedConfiguration",
        entityId: existing.id,
        before: {
          publicId: existing.publicId,
          configuratorProductId: existing.configuratorProductId,
        },
      },
    }),
  ]);
  invalidateAdminRouteData(session.shop);
  return Response.json({ ok: true });
};

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("configurations", () => serverLoader(), 30_000, 180_000);

export default function Configurations() {
  const data = useLoaderData<typeof loader>();
  return (
    <s-page heading="Configurations" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-standard">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Save & share</div>
            <h2>Saved configurations</h2>
            <p>
              Persistent customer or merchant states tied to an exact product
              version, with plan-aware storage limits.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-info">
              {data.total} saved
            </span>
            {data.limit != null && (
              <span className="c3d-resource-pill">
                {data.total.toLocaleString()} / {data.limit.toLocaleString()}
              </span>
            )}
          </div>
        </header>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Recent</div>
              <h3>Configuration history</h3>
              <p>
                Each entry keeps its product and version reference for
                reproducible pricing and output.
              </p>
            </div>
          </div>
          {data.configurations.length ? (
            <div className="c3d-resource-list">
              {data.configurations.map((item) => (
                <div className="c3d-resource-row c3d-config-row" key={item.id}>
                  <Link
                    className="c3d-resource-row-main"
                    to={`/app/products/${item.configuratorProduct.id}`}
                    prefetch="intent"
                  >
                    <strong>{item.configuratorProduct.title}</strong>
                    <small>/{item.publicId}</small>
                  </Link>
                  <span className="c3d-resource-cell">
                    <small>Version</small>
                    <span>
                      v{item.version.versionNumber} · {item.version.stage}
                    </span>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Created</small>
                    <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                  </span>
                  <span className="c3d-resource-cell">
                    <small>Expiry</small>
                    <span>
                      {item.expiresAt
                        ? new Date(item.expiresAt).toLocaleDateString()
                        : "No expiry"}
                    </span>
                  </span>
                  <Form
                    method="post"
                    onSubmit={() =>
                      invalidateClientRouteCache("configurations")
                    }
                  >
                    <input type="hidden" name="intent" value="delete" />
                    <input type="hidden" name="id" value={item.id} />
                    <s-button type="submit" variant="tertiary" tone="critical">
                      Delete
                    </s-button>
                  </Form>
                </div>
              ))}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>No saved configurations yet</strong>
              <span>
                Saved/shareable states will appear here as the save/share
                workflow is used.
              </span>
            </div>
          )}
        </section>
      </div>
    </s-page>
  );
}
