import { createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import {
  applyConfiguratorTemplateDefinition,
  productGraphSchema,
  type ConfiguratorTemplate,
  type ProductGraph,
} from "@configure3d/core";
import prisma from "../db.server";
import { buildBom } from "./bom";
import {
  getConfiguratorProductForShop,
  latestDraft,
  saveDraftGraph,
} from "../domain/product-graph/repository.server";
import { uploadGlbToShopify } from "./shopify-file.server";
import { teamMemberDisplayName } from "./team.server";
import {
  isBinaryGlb,
  isOrganizationInviteCode,
  isSafeLibraryModelUrl,
  LIBRARY_KINDS,
  type LibraryKind,
} from "./library";
import type { TeamRole } from "./team";

type ShopifyAdmin = Parameters<typeof uploadGlbToShopify>[0]["admin"];

type LibraryActor = {
  id: string;
  role: TeamRole;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  shopifyUserId: string;
};

function json(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function actorLabel(actor: LibraryActor) {
  return teamMemberDisplayName(actor);
}

export async function getOrganizationMembership(shop: string) {
  return prisma.organizationStore.findUnique({
    where: { shop },
    include: {
      organization: {
        include: {
          stores: { orderBy: { joinedAt: "asc" } },
        },
      },
    },
  });
}

export async function requireOrganizationMembership(shop: string) {
  const membership = await getOrganizationMembership(shop);
  if (!membership)
    throw new Error("This store is not connected to an organization.");
  return membership;
}

export async function createOrganization(input: {
  shop: string;
  name: string;
  actor: LibraryActor;
}) {
  const existing = await getOrganizationMembership(input.shop);
  if (existing)
    throw new Error("This store already belongs to an organization.");
  const name = input.name.trim().slice(0, 100);
  if (!name) throw new Error("Organization name is required.");
  const label = actorLabel(input.actor);
  return prisma.$transaction(async (tx) => {
    const organization = await tx.organization.create({
      data: { name, ownerShop: input.shop },
    });
    await tx.organizationStore.create({
      data: {
        organizationId: organization.id,
        shop: input.shop,
        label: input.shop,
        joinedByLabel: label,
      },
    });
    await tx.auditLog.create({
      data: {
        shop: input.shop,
        actor: label,
        action: "organization.created",
        entityType: "Organization",
        entityId: organization.id,
        after: { name, ownerShop: input.shop },
      },
    });
    return organization;
  });
}

export async function createOrganizationInvite(input: {
  shop: string;
  actor: LibraryActor;
}) {
  const membership = await requireOrganizationMembership(input.shop);
  if (membership.organization.ownerShop !== input.shop) {
    throw new Error(
      "Only the organization owner store can invite another store.",
    );
  }
  const code = `c3d_org_${randomBytes(24).toString("base64url")}`;
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60_000);
  const label = actorLabel(input.actor);
  const invite = await prisma.organizationInvite.create({
    data: {
      organizationId: membership.organizationId,
      codeHash: digest(code),
      createdByShop: input.shop,
      createdByLabel: label,
      expiresAt,
    },
  });
  await prisma.auditLog.create({
    data: {
      shop: input.shop,
      actor: label,
      action: "organization.invite_created",
      entityType: "OrganizationInvite",
      entityId: invite.id,
      after: { organizationId: membership.organizationId, expiresAt },
    },
  });
  return { code, expiresAt };
}

export async function joinOrganization(input: {
  shop: string;
  code: string;
  actor: LibraryActor;
}) {
  if (await getOrganizationMembership(input.shop)) {
    throw new Error("This store already belongs to an organization.");
  }
  const code = input.code.trim();
  if (!isOrganizationInviteCode(code)) {
    throw new Error("Organization invite code is invalid.");
  }
  const invite = await prisma.organizationInvite.findUnique({
    where: { codeHash: digest(code) },
    include: { organization: true },
  });
  if (!invite || invite.usedAt || invite.expiresAt <= new Date()) {
    throw new Error(
      "Organization invite is invalid, expired, or already used.",
    );
  }
  if (invite.organization.ownerShop === input.shop) {
    throw new Error("The owner store is already part of this organization.");
  }
  const label = actorLabel(input.actor);
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.organizationInvite.updateMany({
      where: { id: invite.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date(), usedByShop: input.shop },
    });
    if (claimed.count !== 1) throw new Error("This invite was already used.");
    const membership = await tx.organizationStore.create({
      data: {
        organizationId: invite.organizationId,
        shop: input.shop,
        label: input.shop,
        joinedByLabel: label,
      },
    });
    await tx.auditLog.create({
      data: {
        shop: input.shop,
        actor: label,
        action: "organization.joined",
        entityType: "Organization",
        entityId: invite.organizationId,
        after: { ownerShop: invite.organization.ownerShop },
      },
    });
    return membership;
  });
}

export async function leaveOrganization(input: {
  shop: string;
  actor: LibraryActor;
}) {
  const membership = await requireOrganizationMembership(input.shop);
  if (membership.organization.ownerShop === input.shop) {
    throw new Error(
      "The organization owner store cannot leave. Delete or transfer the organization in a future enterprise workflow.",
    );
  }
  const label = actorLabel(input.actor);
  await prisma.$transaction(async (tx) => {
    await tx.libraryImport.deleteMany({
      where: { destinationShop: input.shop },
    });
    await tx.sharedLibraryItem.deleteMany({
      where: { sourceShop: input.shop },
    });
    await tx.organizationStore.delete({ where: { id: membership.id } });
    await tx.auditLog.create({
      data: {
        shop: input.shop,
        actor: label,
        action: "organization.left",
        entityType: "Organization",
        entityId: membership.organizationId,
      },
    });
  });
}

async function upsertSharedItem(input: {
  shop: string;
  kind: LibraryKind;
  name: string;
  description?: string | null;
  sourceEntityId?: string | null;
  snapshot: Prisma.InputJsonValue;
  actor: LibraryActor;
}) {
  if (!LIBRARY_KINDS.includes(input.kind))
    throw new Error("Invalid library item type.");
  const membership = await requireOrganizationMembership(input.shop);
  const label = actorLabel(input.actor);
  const existing = input.sourceEntityId
    ? await prisma.sharedLibraryItem.findFirst({
        where: {
          organizationId: membership.organizationId,
          sourceShop: input.shop,
          kind: input.kind,
          sourceEntityId: input.sourceEntityId,
        },
      })
    : null;
  const item = existing
    ? await prisma.sharedLibraryItem.update({
        where: { id: existing.id },
        data: {
          name: input.name,
          description: input.description ?? null,
          snapshot: input.snapshot,
          approvedByLabel: label,
          status: "APPROVED",
        },
      })
    : await prisma.sharedLibraryItem.create({
        data: {
          organizationId: membership.organizationId,
          sourceShop: input.shop,
          kind: input.kind,
          name: input.name,
          description: input.description ?? null,
          sourceEntityId: input.sourceEntityId ?? null,
          snapshot: input.snapshot,
          approvedByLabel: label,
          status: "APPROVED",
        },
      });
  await prisma.auditLog.create({
    data: {
      shop: input.shop,
      actor: label,
      action: existing ? "library.item_updated" : "library.item_shared",
      entityType: "SharedLibraryItem",
      entityId: item.id,
      after: { kind: input.kind, name: input.name },
    },
  });
  return item;
}

export async function shareMaterial(input: {
  shop: string;
  materialId: string;
  actor: LibraryActor;
}) {
  const material = await prisma.materialPreset.findFirst({
    where: { id: input.materialId, shop: input.shop },
  });
  if (!material) throw new Error("Finish not found in this store.");
  return upsertSharedItem({
    shop: input.shop,
    kind: "MATERIAL",
    name: material.name,
    description: material.category,
    sourceEntityId: material.id,
    snapshot: json({
      name: material.name,
      category: material.category,
      kind: material.kind,
      swatch: material.swatch,
      thumbnailUrl: material.thumbnailUrl,
      definition: material.definition,
    }),
    actor: input.actor,
  });
}

export async function shareTemplate(input: {
  shop: string;
  template: ConfiguratorTemplate;
  actor: LibraryActor;
}) {
  return upsertSharedItem({
    shop: input.shop,
    kind: "TEMPLATE",
    name: input.template.name,
    description: input.template.description,
    sourceEntityId: `builtin:${input.template.id}`,
    snapshot: json({ template: input.template }),
    actor: input.actor,
  });
}

export async function shareModel(input: {
  shop: string;
  modelAssetId: string;
  actor: LibraryActor;
}) {
  const asset = await prisma.modelAsset.findFirst({
    where: {
      id: input.modelAssetId,
      status: "READY",
      configuratorProduct: { shop: input.shop },
    },
    include: { configuratorProduct: { select: { title: true } } },
  });
  if (!asset) throw new Error("Choose a ready 3D model from this store.");
  if (!isSafeLibraryModelUrl(asset.sourceUrl)) {
    throw new Error(
      "Only 3D models stored on Shopify CDN can be shared safely.",
    );
  }
  return upsertSharedItem({
    shop: input.shop,
    kind: "MODEL",
    name: asset.originalFilename,
    description: `From ${asset.configuratorProduct.title}`,
    sourceEntityId: asset.id,
    snapshot: json({
      sourceUrl: asset.sourceUrl,
      originalFilename: asset.originalFilename,
      sizeBytes: asset.sizeBytes,
      report: asset.report,
      optimizationReport: asset.optimizationReport,
      isOriginal: asset.isOriginal,
    }),
    actor: input.actor,
  });
}

export async function shareProductionDefinition(input: {
  shop: string;
  productId: string;
  actor: LibraryActor;
}) {
  const product = await getConfiguratorProductForShop(
    input.productId,
    input.shop,
  );
  if (!product) throw new Error("Configurator product not found.");
  const source =
    product.activeVersion ?? latestDraft(product) ?? product.versions[0];
  if (!source) throw new Error("This product has no Product Graph.");
  const graph = productGraphSchema.parse(source.graph) as ProductGraph;
  const bom = buildBom(graph);
  return upsertSharedItem({
    shop: input.shop,
    kind: "PRODUCTION",
    name: `${product.title} · Production v${source.versionNumber}`,
    description: `${bom.items.length} components · ${bom.materialSlots.length} material slots`,
    sourceEntityId: `${product.id}:v${source.versionNumber}`,
    snapshot: json({
      productTitle: product.title,
      sourceProductId: product.id,
      versionNumber: source.versionNumber,
      bom,
    }),
    actor: input.actor,
  });
}

async function itemForStore(shop: string, itemId: string) {
  const membership = await requireOrganizationMembership(shop);
  const item = await prisma.sharedLibraryItem.findFirst({
    where: {
      id: itemId,
      organizationId: membership.organizationId,
      status: "APPROVED",
    },
  });
  if (!item)
    throw new Error("Shared library item is unavailable to this store.");
  return { membership, item };
}

async function logImport(input: {
  organizationId: string;
  itemId: string;
  shop: string;
  entityType?: string | null;
  entityId?: string | null;
  actor: LibraryActor;
}) {
  const label = actorLabel(input.actor);
  const imported = await prisma.libraryImport.create({
    data: {
      organizationId: input.organizationId,
      sharedLibraryItemId: input.itemId,
      destinationShop: input.shop,
      destinationEntityType: input.entityType ?? null,
      destinationEntityId: input.entityId ?? null,
      importedByLabel: label,
    },
  });
  await prisma.auditLog.create({
    data: {
      shop: input.shop,
      actor: label,
      action: "library.item_imported",
      entityType: "SharedLibraryItem",
      entityId: input.itemId,
      after: {
        destinationEntityType: input.entityType,
        destinationEntityId: input.entityId,
      },
    },
  });
  return imported;
}

export async function importSharedMaterial(input: {
  shop: string;
  itemId: string;
  actor: LibraryActor;
}) {
  const { membership, item } = await itemForStore(input.shop, input.itemId);
  if (item.kind !== "MATERIAL") throw new Error("This is not a shared finish.");
  const snapshot = item.snapshot as Record<string, unknown>;
  const name = String(snapshot.name ?? item.name).slice(0, 120);
  const category = String(snapshot.category ?? "Organization").slice(0, 120);
  const material = await prisma.materialPreset.upsert({
    where: { shop_name_category: { shop: input.shop, name, category } },
    create: {
      shop: input.shop,
      name,
      category,
      kind: String(snapshot.kind ?? "PBR"),
      swatch: typeof snapshot.swatch === "string" ? snapshot.swatch : null,
      thumbnailUrl:
        typeof snapshot.thumbnailUrl === "string"
          ? snapshot.thumbnailUrl
          : null,
      definition: json(snapshot.definition ?? {}),
    },
    update: {
      kind: String(snapshot.kind ?? "PBR"),
      swatch: typeof snapshot.swatch === "string" ? snapshot.swatch : null,
      thumbnailUrl:
        typeof snapshot.thumbnailUrl === "string"
          ? snapshot.thumbnailUrl
          : null,
      definition: json(snapshot.definition ?? {}),
    },
  });
  await logImport({
    organizationId: membership.organizationId,
    itemId: item.id,
    shop: input.shop,
    entityType: "MaterialPreset",
    entityId: material.id,
    actor: input.actor,
  });
  return material;
}

export async function importSharedTemplate(input: {
  shop: string;
  itemId: string;
  productId: string;
  actor: LibraryActor;
}) {
  const { membership, item } = await itemForStore(input.shop, input.itemId);
  if (item.kind !== "TEMPLATE")
    throw new Error("This is not a shared template.");
  const template = (item.snapshot as { template?: ConfiguratorTemplate })
    .template;
  if (!template?.id || !Array.isArray(template.options)) {
    throw new Error("Shared template snapshot is invalid.");
  }
  const product = await getConfiguratorProductForShop(
    input.productId,
    input.shop,
  );
  if (!product) throw new Error("Destination product not found.");
  const source =
    latestDraft(product) ?? product.activeVersion ?? product.versions[0];
  if (!source) throw new Error("Destination product has no Product Graph.");
  const graph = productGraphSchema.parse(source.graph) as ProductGraph;
  const result = applyConfiguratorTemplateDefinition(graph, template);
  await saveDraftGraph({
    productId: product.id,
    shop: input.shop,
    graph: result.graph,
    actor: actorLabel(input.actor),
    summary: `Imported organization template ${item.name}`,
  });
  await logImport({
    organizationId: membership.organizationId,
    itemId: item.id,
    shop: input.shop,
    entityType: "ConfiguratorProduct",
    entityId: product.id,
    actor: input.actor,
  });
  return result;
}

export async function importSharedModel(input: {
  shop: string;
  itemId: string;
  productId: string;
  admin: ShopifyAdmin;
  actor: LibraryActor;
}) {
  const { membership, item } = await itemForStore(input.shop, input.itemId);
  if (item.kind !== "MODEL") throw new Error("This is not a shared 3D model.");
  const product = await prisma.configuratorProduct.findFirst({
    where: { id: input.productId, shop: input.shop },
    select: { id: true, title: true },
  });
  if (!product) throw new Error("Destination product not found.");
  const snapshot = item.snapshot as Record<string, unknown>;
  const sourceUrl = String(snapshot.sourceUrl ?? "");
  if (!isSafeLibraryModelUrl(sourceUrl))
    throw new Error("Shared model source is invalid.");
  const response = await fetch(sourceUrl, {
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok)
    throw new Error(
      `Shared model could not be downloaded (${response.status}).`,
    );
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > 32 * 1024 * 1024) {
    throw new Error(
      "Shared model exceeds the 32 MB organization copy safety limit.",
    );
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.byteLength || bytes.byteLength > 32 * 1024 * 1024) {
    throw new Error(
      "Shared model is empty or exceeds the 32 MB copy safety limit.",
    );
  }
  if (!isBinaryGlb(bytes)) {
    throw new Error("Shared model is not a valid binary GLB file.");
  }
  const filename = String(snapshot.originalFilename ?? item.name)
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .slice(0, 120);
  if (!filename.toLowerCase().endsWith(".glb")) {
    throw new Error("Shared model must be a GLB file.");
  }
  const uploaded = await uploadGlbToShopify({
    admin: input.admin,
    filename,
    bytes,
    alt: `Configure3D organization model: ${filename}`,
  });
  const asset = await prisma.modelAsset.create({
    data: {
      configuratorProductId: product.id,
      shopifyFileId: uploaded.id,
      sourceUrl: uploaded.url ?? uploaded.resourceUrl,
      originalFilename: filename,
      sizeBytes: bytes.byteLength,
      status: uploaded.url
        ? "READY"
        : uploaded.status === "FAILED"
          ? "FAILED"
          : "PROCESSING",
      report: snapshot.report ? json(snapshot.report) : undefined,
      optimizationReport: snapshot.optimizationReport
        ? json(snapshot.optimizationReport)
        : undefined,
      isOriginal: true,
    },
  });
  await logImport({
    organizationId: membership.organizationId,
    itemId: item.id,
    shop: input.shop,
    entityType: "ModelAsset",
    entityId: asset.id,
    actor: input.actor,
  });
  return asset;
}

export async function sharedProductionSnapshot(input: {
  shop: string;
  itemId: string;
  actor: LibraryActor;
}) {
  const { membership, item } = await itemForStore(input.shop, input.itemId);
  if (item.kind !== "PRODUCTION") {
    throw new Error("This is not a production definition.");
  }
  await logImport({
    organizationId: membership.organizationId,
    itemId: item.id,
    shop: input.shop,
    entityType: "ProductionDefinition",
    entityId: item.id,
    actor: input.actor,
  });
  return item;
}

export async function deleteSharedLibraryItem(input: {
  shop: string;
  itemId: string;
  actor: LibraryActor;
}) {
  const membership = await requireOrganizationMembership(input.shop);
  const item = await prisma.sharedLibraryItem.findFirst({
    where: { id: input.itemId, organizationId: membership.organizationId },
  });
  if (!item) throw new Error("Shared library item not found.");
  const canDelete =
    item.sourceShop === input.shop ||
    membership.organization.ownerShop === input.shop;
  if (!canDelete)
    throw new Error(
      "Only the source store or organization owner can remove this item.",
    );
  await prisma.sharedLibraryItem.delete({ where: { id: item.id } });
  await prisma.auditLog.create({
    data: {
      shop: input.shop,
      actor: actorLabel(input.actor),
      action: "library.item_removed",
      entityType: "SharedLibraryItem",
      entityId: item.id,
      before: { kind: item.kind, name: item.name, sourceShop: item.sourceShop },
    },
  });
}
