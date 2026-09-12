import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import { CONFIGURATOR_TEMPLATES } from "@configure3d/core";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  createOrganization,
  createOrganizationInvite,
  deleteSharedLibraryItem,
  getOrganizationMembership,
  importSharedMaterial,
  importSharedModel,
  importSharedTemplate,
  joinOrganization,
  leaveOrganization,
  shareMaterial,
  shareModel,
  shareProductionDefinition,
  shareTemplate,
} from "../saas/library.server";
import { LIBRARY_KIND_COPY, type LibraryKind } from "../saas/library";
import { ensureTeamMember, requireTeamPermission } from "../saas/team.server";
import { roleHasPermission, TEAM_ROLE_COPY } from "../saas/team";
import { invalidateAdminRouteData } from "../lib/admin-route-cache.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const actor = await ensureTeamMember(session);
  const membership = await getOrganizationMembership(session.shop);
  if (!membership) {
    return {
      role: actor.role,
      roleLabel: TEAM_ROLE_COPY[actor.role].label,
      canManage: roleHasPermission(actor.role, "library:manage"),
      canImportDesign: roleHasPermission(actor.role, "design"),
      canImportProduction: roleHasPermission(actor.role, "production"),
      membership: null,
      items: [],
      materials: [],
      models: [],
      products: [],
      templates: CONFIGURATOR_TEMPLATES,
      imports: [],
    };
  }

  const [items, materials, models, products, imports] = await Promise.all([
    prisma.sharedLibraryItem.findMany({
      where: {
        organizationId: membership.organizationId,
        status: "APPROVED",
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: {
        id: true,
        kind: true,
        name: true,
        description: true,
        sourceShop: true,
        approvedByLabel: true,
        updatedAt: true,
        _count: { select: { imports: true } },
      },
    }),
    prisma.materialPreset.findMany({
      where: { shop: session.shop },
      orderBy: [{ category: "asc" }, { name: "asc" }],
      take: 200,
      select: { id: true, name: true, category: true, swatch: true },
    }),
    prisma.modelAsset.findMany({
      where: {
        status: "READY",
        configuratorProduct: { shop: session.shop },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: {
        id: true,
        originalFilename: true,
        sizeBytes: true,
        configuratorProduct: { select: { title: true } },
      },
    }),
    prisma.configuratorProduct.findMany({
      where: { shop: session.shop },
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: { id: true, title: true, activeVersionId: true },
    }),
    prisma.libraryImport.findMany({
      where: {
        organizationId: membership.organizationId,
        destinationShop: session.shop,
      },
      orderBy: { createdAt: "desc" },
      take: 40,
      select: {
        id: true,
        destinationEntityType: true,
        importedByLabel: true,
        createdAt: true,
        sharedLibraryItem: { select: { name: true, kind: true } },
      },
    }),
  ]);

  return {
    role: actor.role,
    roleLabel: TEAM_ROLE_COPY[actor.role].label,
    canManage: roleHasPermission(actor.role, "library:manage"),
    canImportDesign: roleHasPermission(actor.role, "design"),
    canImportProduction: roleHasPermission(actor.role, "production"),
    membership: {
      id: membership.id,
      organizationId: membership.organizationId,
      organizationName: membership.organization.name,
      ownerShop: membership.organization.ownerShop,
      isOwnerStore: membership.organization.ownerShop === session.shop,
      stores: membership.organization.stores.map((store) => ({
        shop: store.shop,
        label: store.label,
        joinedAt: store.joinedAt.toISOString(),
      })),
    },
    items: items.map((item) => ({
      ...item,
      kind: item.kind as LibraryKind,
      updatedAt: item.updatedAt.toISOString(),
      importCount: item._count.imports,
      canRemove:
        roleHasPermission(actor.role, "library:manage") &&
        (item.sourceShop === session.shop ||
          membership.organization.ownerShop === session.shop),
    })),
    materials,
    models,
    products,
    templates: CONFIGURATOR_TEMPLATES,
    imports: imports.map((entry) => ({
      ...entry,
      createdAt: entry.createdAt.toISOString(),
      kind: entry.sharedLibraryItem.kind as LibraryKind,
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const actor = await ensureTeamMember(session);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "create-organization") {
      await requireTeamPermission(session, "library:manage");
      const organization = await createOrganization({
        shop: session.shop,
        name: String(form.get("name") ?? ""),
        actor,
      });
      return Response.json({
        ok: true,
        message: `${organization.name} created. This store is the organization owner.`,
      });
    }
    if (intent === "join-organization") {
      await requireTeamPermission(session, "library:manage");
      await joinOrganization({
        shop: session.shop,
        code: String(form.get("code") ?? ""),
        actor,
      });
      return Response.json({
        ok: true,
        message: "Store joined the organization. Shared items are now visible.",
      });
    }
    if (intent === "create-invite") {
      await requireTeamPermission(session, "library:manage");
      const invite = await createOrganizationInvite({
        shop: session.shop,
        actor,
      });
      return Response.json({
        ok: true,
        message: `Invite created. It expires ${invite.expiresAt.toLocaleDateString()}. Copy it now; Configure3D will not show it again.`,
        inviteCode: invite.code,
      });
    }
    if (intent === "leave-organization") {
      await requireTeamPermission(session, "library:manage");
      await leaveOrganization({ shop: session.shop, actor });
      return Response.json({
        ok: true,
        message: "This store left the organization.",
      });
    }
    if (intent === "share-material") {
      await requireTeamPermission(session, "library:manage");
      const item = await shareMaterial({
        shop: session.shop,
        materialId: String(form.get("materialId") ?? ""),
        actor,
      });
      return Response.json({
        ok: true,
        message: `${item.name} shared with the organization.`,
      });
    }
    if (intent === "share-template") {
      await requireTeamPermission(session, "library:manage");
      const templateId = String(form.get("templateId") ?? "");
      const template = CONFIGURATOR_TEMPLATES.find(
        (item) => item.id === templateId,
      );
      if (!template) throw new Error("Template not found.");
      const item = await shareTemplate({ shop: session.shop, template, actor });
      return Response.json({
        ok: true,
        message: `${item.name} frozen and shared with the organization.`,
      });
    }
    if (intent === "share-model") {
      await requireTeamPermission(session, "library:manage");
      const item = await shareModel({
        shop: session.shop,
        modelAssetId: String(form.get("modelAssetId") ?? ""),
        actor,
      });
      return Response.json({
        ok: true,
        message: `${item.name} shared with the organization.`,
      });
    }
    if (intent === "share-production") {
      await requireTeamPermission(session, "library:manage");
      const item = await shareProductionDefinition({
        shop: session.shop,
        productId: String(form.get("productId") ?? ""),
        actor,
      });
      return Response.json({
        ok: true,
        message: `${item.name} shared as a versioned production snapshot.`,
      });
    }
    if (intent === "import-material") {
      await requireTeamPermission(session, "design");
      const material = await importSharedMaterial({
        shop: session.shop,
        itemId: String(form.get("itemId") ?? ""),
        actor,
      });
      invalidateAdminRouteData(session.shop);
      return Response.json({
        ok: true,
        message: `${material.name} copied into this store’s Finishes library.`,
      });
    }
    if (intent === "import-template") {
      await requireTeamPermission(session, "design");
      const result = await importSharedTemplate({
        shop: session.shop,
        itemId: String(form.get("itemId") ?? ""),
        productId: String(form.get("productId") ?? ""),
        actor,
      });
      invalidateAdminRouteData(session.shop);
      return Response.json({
        ok: true,
        message: `${result.template.name} copied into the selected draft · ${result.added.length} choices added, ${result.skipped.length} already present.`,
      });
    }
    if (intent === "import-model") {
      await requireTeamPermission(session, "design");
      const asset = await importSharedModel({
        shop: session.shop,
        itemId: String(form.get("itemId") ?? ""),
        productId: String(form.get("productId") ?? ""),
        admin,
        actor,
      });
      invalidateAdminRouteData(session.shop);
      return Response.json({
        ok: true,
        message: `${asset.originalFilename} copied into this store’s Shopify Files. ${asset.status === "READY" ? "It is ready to use." : "Shopify is processing the copy; refresh Models shortly."}`,
      });
    }
    if (intent === "delete-item") {
      await requireTeamPermission(session, "library:manage");
      await deleteSharedLibraryItem({
        shop: session.shop,
        itemId: String(form.get("itemId") ?? ""),
        actor,
      });
      return Response.json({
        ok: true,
        message: "Shared item removed from the organization library.",
      });
    }
    throw new Error("Unsupported organization library action.");
  } catch (caught) {
    if (caught instanceof Response) return caught;
    return Response.json(
      {
        ok: false,
        error:
          caught instanceof Error
            ? caught.message
            : "Organization library action failed.",
      },
      { status: 400 },
    );
  }
};

function mb(bytes: number | null) {
  if (!bytes) return "—";
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function LibraryPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData() as
    | { ok: boolean; message?: string; error?: string; inviteCode?: string }
    | undefined;

  if (!data.membership) {
    return (
      <s-page heading="Organization library" inlineSize="large">
        <div className="c3d-resource-page c3d-layout-wide">
          <header className="c3d-resource-head">
            <div>
              <div className="c3d-resource-eyebrow">Multi-store setup</div>
              <h2>Share approved building blocks across your stores</h2>
              <p>
                Stores are isolated by default. An Owner must explicitly create
                an organization or join one with a one-time invite code.
              </p>
            </div>
            <span className="c3d-resource-pill is-info">
              Your role · {data.roleLabel}
            </span>
          </header>
          {actionData && (
            <s-banner tone={actionData.ok ? "success" : "critical"}>
              <s-paragraph>
                {actionData.message ?? actionData.error}
              </s-paragraph>
            </s-banner>
          )}
          {data.canManage ? (
            <div className="c3d-library-setup-grid">
              <section className="c3d-resource-card c3d-library-setup-card">
                <div className="c3d-resource-card-head">
                  <div>
                    <div className="c3d-resource-eyebrow">Start here</div>
                    <h3>Create an organization</h3>
                    <p>
                      Use this store as the organization owner. You can invite
                      other Shopify stores afterwards.
                    </p>
                  </div>
                </div>
                <Form
                  method="post"
                  className="c3d-resource-card-body c3d-developer-form"
                >
                  <input
                    type="hidden"
                    name="intent"
                    value="create-organization"
                  />
                  <label className="is-wide">
                    <span>Organization name</span>
                    <input name="name" placeholder="Acme Commerce" required />
                  </label>
                  <s-button type="submit" variant="primary">
                    Create organization
                  </s-button>
                </Form>
              </section>
              <section className="c3d-resource-card c3d-library-setup-card">
                <div className="c3d-resource-card-head">
                  <div>
                    <div className="c3d-resource-eyebrow">Already invited?</div>
                    <h3>Join an organization</h3>
                    <p>
                      Paste the one-time invite code from the owner store. Codes
                      expire after seven days and can be used once.
                    </p>
                  </div>
                </div>
                <Form
                  method="post"
                  className="c3d-resource-card-body c3d-developer-form"
                >
                  <input
                    type="hidden"
                    name="intent"
                    value="join-organization"
                  />
                  <label className="is-wide">
                    <span>Invite code</span>
                    <input name="code" placeholder="c3d_org_…" required />
                  </label>
                  <s-button type="submit" variant="primary">
                    Join organization
                  </s-button>
                </Form>
              </section>
            </div>
          ) : (
            <s-banner tone="info">
              <s-paragraph>
                Only a Configure3D Owner can connect this store to an
                organization.
              </s-paragraph>
            </s-banner>
          )}
        </div>
      </s-page>
    );
  }

  const designItems = data.items.filter((item) => item.kind !== "PRODUCTION");
  const productionItems = data.items.filter(
    (item) => item.kind === "PRODUCTION",
  );

  return (
    <s-page heading="Organization library" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-wide">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">
              {data.membership.organizationName}
            </div>
            <h2>Approved assets, copied safely between stores</h2>
            <p>
              Shared items are snapshots. Importing copies them into the current
              store; future edits in the source store do not silently overwrite
              the destination.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-success">
              {data.membership.stores.length} stores
            </span>
            <span className="c3d-resource-pill is-info">
              {data.items.length} shared
            </span>
            <span className="c3d-resource-pill">{data.roleLabel}</span>
          </div>
        </header>

        {actionData && (
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>{actionData.message ?? actionData.error}</s-paragraph>
            {actionData.inviteCode && (
              <div className="c3d-secret-once">
                <strong>Organization invite · shown once</strong>
                <code>{actionData.inviteCode}</code>
              </div>
            )}
          </s-banner>
        )}

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Stores</div>
              <h3>Organization membership</h3>
              <p>No cross-store data is visible without explicit membership.</p>
            </div>
            {data.canManage && data.membership.isOwnerStore && (
              <Form method="post">
                <input type="hidden" name="intent" value="create-invite" />
                <s-button type="submit" variant="primary">
                  Invite another store
                </s-button>
              </Form>
            )}
          </div>
          <div className="c3d-library-store-list">
            {data.membership.stores.map((store) => (
              <div key={store.shop}>
                <span>
                  <strong>{store.label ?? store.shop}</strong>
                  <small>{store.shop}</small>
                </span>
                {store.shop === data.membership?.ownerShop && (
                  <span className="c3d-resource-pill is-success">
                    Owner store
                  </span>
                )}
                <small>
                  Joined {new Date(store.joinedAt).toLocaleDateString()}
                </small>
              </div>
            ))}
          </div>
          {data.canManage && !data.membership.isOwnerStore && (
            <Form method="post">
              <input type="hidden" name="intent" value="leave-organization" />
              <s-button type="submit" variant="tertiary" tone="critical">
                Leave organization
              </s-button>
            </Form>
          )}
        </section>

        {data.canManage && (
          <section className="c3d-resource-card">
            <div className="c3d-resource-card-head">
              <div>
                <div className="c3d-resource-eyebrow">
                  Share from this store
                </div>
                <h3>Approve a reusable building block</h3>
                <p>
                  Sharing is an explicit data-egress action and is Owner-only.
                  Existing shared items from the same source are updated in
                  place.
                </p>
              </div>
            </div>
            <div className="c3d-library-share-grid">
              <Form method="post">
                <input type="hidden" name="intent" value="share-material" />
                <strong>Finish</strong>
                <select name="materialId" required defaultValue="">
                  <option value="" disabled>
                    Choose finish…
                  </option>
                  {data.materials.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.category} · {item.name}
                    </option>
                  ))}
                </select>
                <s-button type="submit" variant="tertiary">
                  Share finish
                </s-button>
              </Form>
              <Form method="post">
                <input type="hidden" name="intent" value="share-template" />
                <strong>Template</strong>
                <select name="templateId" required defaultValue="">
                  <option value="" disabled>
                    Choose template…
                  </option>
                  {data.templates.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <s-button type="submit" variant="tertiary">
                  Freeze & share
                </s-button>
              </Form>
              <Form method="post">
                <input type="hidden" name="intent" value="share-model" />
                <strong>3D model</strong>
                <select name="modelAssetId" required defaultValue="">
                  <option value="" disabled>
                    Choose model…
                  </option>
                  {data.models.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.configuratorProduct.title} · {item.originalFilename}{" "}
                      · {mb(item.sizeBytes)}
                    </option>
                  ))}
                </select>
                <s-button type="submit" variant="tertiary">
                  Share model
                </s-button>
              </Form>
              <Form method="post">
                <input type="hidden" name="intent" value="share-production" />
                <strong>Production definition</strong>
                <select name="productId" required defaultValue="">
                  <option value="" disabled>
                    Choose product…
                  </option>
                  {data.products.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
                <s-button type="submit" variant="tertiary">
                  Share BOM snapshot
                </s-button>
              </Form>
            </div>
          </section>
        )}

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Shared design library</div>
              <h3>Finishes, templates, and models</h3>
            </div>
          </div>
          <div className="c3d-library-item-grid">
            {designItems.map((item) => (
              <article key={item.id}>
                <header>
                  <span className="c3d-resource-pill is-info">
                    {LIBRARY_KIND_COPY[item.kind].label}
                  </span>
                  <small>{item.importCount} imports</small>
                </header>
                <strong>{item.name}</strong>
                <p>
                  {item.description ?? LIBRARY_KIND_COPY[item.kind].description}
                </p>
                <small>
                  Shared by {item.sourceShop} · approved by{" "}
                  {item.approvedByLabel ?? "Owner"}
                </small>
                {data.canImportDesign && item.kind === "MATERIAL" && (
                  <Form method="post">
                    <input
                      type="hidden"
                      name="intent"
                      value="import-material"
                    />
                    <input type="hidden" name="itemId" value={item.id} />
                    <s-button type="submit" variant="primary">
                      Copy into this store
                    </s-button>
                  </Form>
                )}
                {data.canImportDesign &&
                  (item.kind === "TEMPLATE" || item.kind === "MODEL") && (
                    <Form method="post" className="c3d-library-copy-form">
                      <input
                        type="hidden"
                        name="intent"
                        value={
                          item.kind === "TEMPLATE"
                            ? "import-template"
                            : "import-model"
                        }
                      />
                      <input type="hidden" name="itemId" value={item.id} />
                      <select name="productId" required defaultValue="">
                        <option value="" disabled>
                          Copy into product…
                        </option>
                        {data.products.map((product) => (
                          <option value={product.id} key={product.id}>
                            {product.title}
                          </option>
                        ))}
                      </select>
                      <s-button type="submit" variant="primary">
                        Copy into product
                      </s-button>
                    </Form>
                  )}
                {item.canRemove && (
                  <Form method="post">
                    <input type="hidden" name="intent" value="delete-item" />
                    <input type="hidden" name="itemId" value={item.id} />
                    <s-button type="submit" variant="tertiary" tone="critical">
                      Remove
                    </s-button>
                  </Form>
                )}{" "}
              </article>
            ))}
            {!designItems.length && (
              <div className="c3d-resource-empty">
                No shared design items yet.
              </div>
            )}
          </div>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Production library</div>
              <h3>Versioned BOM definitions</h3>
              <p>
                Production snapshots are immutable handoff files, not silent
                live links.
              </p>
            </div>
          </div>
          <div className="c3d-library-production-list">
            {productionItems.map((item) => (
              <div key={item.id}>
                <span>
                  <strong>{item.name}</strong>
                  <small>{item.description}</small>
                </span>
                <span className="c3d-resource-pill">{item.sourceShop}</span>
                {data.canImportProduction && (
                  <s-button
                    href={`/app/library/${item.id}/download`}
                    variant="tertiary"
                  >
                    Download JSON
                  </s-button>
                )}
              </div>
            ))}
            {!productionItems.length && (
              <div className="c3d-resource-empty">
                No shared production definitions yet.
              </div>
            )}
          </div>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">This store</div>
              <h3>Recent copies</h3>
            </div>
          </div>
          <div className="c3d-library-import-list">
            {data.imports.map((entry) => (
              <div key={entry.id}>
                <span className="c3d-resource-pill">
                  {LIBRARY_KIND_COPY[entry.kind].label}
                </span>
                <strong>{entry.sharedLibraryItem.name}</strong>
                <small>{entry.destinationEntityType ?? "Reference"}</small>
                <small>{new Date(entry.createdAt).toLocaleString()}</small>
              </div>
            ))}
            {!data.imports.length && (
              <div className="c3d-resource-empty">
                No organization imports in this store yet.
              </div>
            )}
          </div>
        </section>
      </div>
    </s-page>
  );
}
