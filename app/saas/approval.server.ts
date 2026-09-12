import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import {
  productGraphSchema,
  runQa,
  type ProductGraph,
} from "../domain/product-graph";
import prisma from "../db.server";
import {
  APPROVAL_KINDS,
  approvalStatusLabel,
  type ApprovalKind,
  type ApprovalStatus,
} from "./approval";
import {
  roleHasPermission,
  TEAM_ROLE_COPY,
  type TeamPermission,
  type TeamRole,
} from "./team";
import { teamMemberDisplayName } from "./team.server";

type ApprovalActor = {
  id: string;
  role: TeamRole;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  shopifyUserId: string;
};

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, canonicalize(nested)]),
    );
  }
  return value;
}

export function graphFingerprint(graph: ProductGraph) {
  return createHash("sha256")
    .update(JSON.stringify(canonicalize(graph)))
    .digest("hex");
}

function approvalPermission(kind: ApprovalKind): TeamPermission {
  return kind === "PRICING" ? "pricing:approve" : "publish:approve";
}

export function canReviewApproval(role: TeamRole, kind: ApprovalKind) {
  return roleHasPermission(role, approvalPermission(kind));
}

export async function createApprovalRequest(input: {
  shop: string;
  productId: string;
  versionId: string;
  kind: ApprovalKind;
  actor: ApprovalActor;
  note?: string | null;
}) {
  if (!APPROVAL_KINDS.includes(input.kind)) {
    throw new Error("Unsupported approval type.");
  }
  if (!roleHasPermission(input.actor.role, "approval:request")) {
    throw new Error(
      `${TEAM_ROLE_COPY[input.actor.role].label} access cannot request approvals.`,
    );
  }
  const version = await prisma.configurationVersion.findFirst({
    where: {
      id: input.versionId,
      configuratorProductId: input.productId,
      stage: "DRAFT",
      configuratorProduct: { shop: input.shop },
    },
    select: {
      id: true,
      versionNumber: true,
      graph: true,
      configuratorProduct: { select: { title: true } },
    },
  });
  if (!version) throw new Error("Current draft was not found.");
  const graph = productGraphSchema.parse(version.graph) as ProductGraph;
  if (input.kind === "PUBLISH") {
    const qa = runQa(graph);
    if (!qa.valid) {
      throw new Error("Fix QA errors before requesting publish approval.");
    }
  }
  const graphHash = graphFingerprint(graph);
  const existing = await prisma.approvalRequest.findFirst({
    where: {
      shop: input.shop,
      configuratorProductId: input.productId,
      configurationVersionId: version.id,
      kind: input.kind,
      status: "PENDING",
      graphHash,
    },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return { request: existing, reused: true };

  const requestedByLabel = teamMemberDisplayName(input.actor);
  const now = new Date();
  const request = await prisma.$transaction(async (tx) => {
    await tx.approvalRequest.updateMany({
      where: {
        shop: input.shop,
        configuratorProductId: input.productId,
        configurationVersionId: version.id,
        kind: input.kind,
        status: { in: ["PENDING", "APPROVED"] },
      },
      data: {
        status: "STALE",
        resolutionNote: "Superseded by a newer review request.",
        resolvedAt: now,
      },
    });
    const created = await tx.approvalRequest.create({
      data: {
        shop: input.shop,
        configuratorProductId: input.productId,
        configurationVersionId: version.id,
        kind: input.kind,
        status: "PENDING",
        graphHash,
        requestedByMemberId: input.actor.id,
        requestedByLabel,
        requestNote: input.note?.trim().slice(0, 1000) || null,
      },
    });
    await tx.auditLog.create({
      data: {
        shop: input.shop,
        actor: requestedByLabel,
        action: "approval.requested",
        entityType: "ApprovalRequest",
        entityId: created.id,
        after: {
          kind: input.kind,
          productId: input.productId,
          productTitle: version.configuratorProduct.title,
          version: version.versionNumber,
          graphHash,
        },
      },
    });
    return created;
  });
  return { request, reused: false };
}

export async function reviewApprovalRequest(input: {
  shop: string;
  requestId: string;
  actor: ApprovalActor;
  decision: "APPROVED" | "REJECTED";
  note?: string | null;
}) {
  const request = await prisma.approvalRequest.findFirst({
    where: { id: input.requestId, shop: input.shop },
  });
  if (!request) throw new Error("Approval request not found.");
  const kind = request.kind as ApprovalKind;
  if (!APPROVAL_KINDS.includes(kind)) throw new Error("Invalid approval type.");
  if (!canReviewApproval(input.actor.role, kind)) {
    throw new Error(
      `${TEAM_ROLE_COPY[input.actor.role].label} access cannot review ${kind.toLowerCase()} approvals.`,
    );
  }
  if (request.status !== "PENDING") {
    throw new Error("This request is no longer waiting for review.");
  }
  const version = await prisma.configurationVersion.findFirst({
    where: {
      id: request.configurationVersionId,
      configuratorProductId: request.configuratorProductId,
      stage: "DRAFT",
      configuratorProduct: { shop: input.shop },
    },
    select: { graph: true },
  });
  if (!version)
    throw new Error("The draft behind this request no longer exists.");
  const graph = productGraphSchema.parse(version.graph) as ProductGraph;
  const currentHash = graphFingerprint(graph);
  if (currentHash !== request.graphHash) {
    await prisma.approvalRequest.update({
      where: { id: request.id },
      data: {
        status: "STALE",
        resolutionNote: "The draft changed after this review was requested.",
        resolvedAt: new Date(),
      },
    });
    throw new Error("The draft changed. Create a fresh approval request.");
  }
  const resolvedByLabel = teamMemberDisplayName(input.actor);
  const updated = await prisma.$transaction(async (tx) => {
    const resolved = await tx.approvalRequest.update({
      where: { id: request.id },
      data: {
        status: input.decision,
        resolvedByMemberId: input.actor.id,
        resolvedByLabel,
        resolutionNote: input.note?.trim().slice(0, 1000) || null,
        resolvedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        shop: input.shop,
        actor: resolvedByLabel,
        action:
          input.decision === "APPROVED"
            ? "approval.approved"
            : "approval.rejected",
        entityType: "ApprovalRequest",
        entityId: request.id,
        before: { status: request.status },
        after: { status: input.decision, kind },
      },
    });
    return resolved;
  });
  return updated;
}

export async function cancelApprovalRequest(input: {
  shop: string;
  requestId: string;
  actor: ApprovalActor;
}) {
  const request = await prisma.approvalRequest.findFirst({
    where: { id: input.requestId, shop: input.shop },
  });
  if (!request) throw new Error("Approval request not found.");
  const canCancel =
    request.requestedByMemberId === input.actor.id ||
    roleHasPermission(input.actor.role, "team:manage");
  if (!canCancel)
    throw new Error("Only the requester or an Owner can cancel this review.");
  if (!["PENDING", "APPROVED"].includes(request.status)) {
    throw new Error("This request can no longer be cancelled.");
  }
  const label = teamMemberDisplayName(input.actor);
  return prisma.$transaction(async (tx) => {
    const cancelled = await tx.approvalRequest.update({
      where: { id: request.id },
      data: {
        status: "CANCELLED",
        resolvedByMemberId: input.actor.id,
        resolvedByLabel: label,
        resolutionNote: "Cancelled by the requester or Owner.",
        resolvedAt: new Date(),
      },
    });
    await tx.auditLog.create({
      data: {
        shop: input.shop,
        actor: label,
        action: "approval.cancelled",
        entityType: "ApprovalRequest",
        entityId: request.id,
        before: { status: request.status },
        after: { status: "CANCELLED" },
      },
    });
    return cancelled;
  });
}

async function assertPublishApprovalStateWithClient(
  client: Pick<Prisma.TransactionClient, "approvalRequest">,
  input: {
    shop: string;
    productId: string;
    versionId: string;
    graph: ProductGraph;
  },
) {
  const currentHash = graphFingerprint(input.graph);
  const requests = await client.approvalRequest.findMany({
    where: {
      shop: input.shop,
      configuratorProductId: input.productId,
      configurationVersionId: input.versionId,
      kind: { in: ["PRICING", "PUBLISH"] },
    },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const latestByKind = new Map<ApprovalKind, (typeof requests)[number]>();
  for (const request of requests) {
    const kind = request.kind as ApprovalKind;
    if (APPROVAL_KINDS.includes(kind) && !latestByKind.has(kind)) {
      latestByKind.set(kind, request);
    }
  }
  for (const kind of APPROVAL_KINDS) {
    const request = latestByKind.get(kind);
    if (!request) continue;
    if (request.graphHash !== currentHash) {
      if (["PENDING", "APPROVED"].includes(request.status)) {
        await client.approvalRequest.update({
          where: { id: request.id },
          data: {
            status: "STALE",
            resolutionNote: "The draft changed after this review.",
            resolvedAt: new Date(),
          },
        });
      }
      throw new Error(
        `${kind === "PRICING" ? "Pricing" : "Publish"} approval is stale because the draft changed. Request a new review.`,
      );
    }
    if (request.status !== "APPROVED") {
      throw new Error(
        `${kind === "PRICING" ? "Pricing" : "Publish"} review is ${approvalStatusLabel(request.status as ApprovalStatus).toLowerCase()}. Resolve it before publishing.`,
      );
    }
  }
  return { graphHash: currentHash, gatedKinds: [...latestByKind.keys()] };
}

export async function assertPublishApprovalState(input: {
  shop: string;
  productId: string;
  versionId: string;
  graph: ProductGraph;
}) {
  return assertPublishApprovalStateWithClient(prisma, input);
}

export async function assertPublishApprovalStateInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    shop: string;
    productId: string;
    versionId: string;
    graph: ProductGraph;
  },
) {
  return assertPublishApprovalStateWithClient(tx, input);
}

export async function markApprovalsStaleForDraft(
  tx: Prisma.TransactionClient,
  input: { versionId: string; graph: ProductGraph },
) {
  const graphHash = graphFingerprint(input.graph);
  await tx.approvalRequest.updateMany({
    where: {
      configurationVersionId: input.versionId,
      status: { in: ["PENDING", "APPROVED"] },
      graphHash: { not: graphHash },
    },
    data: {
      status: "STALE",
      resolutionNote: "The draft changed after this review was requested.",
      resolvedAt: new Date(),
    },
  });
  return graphHash;
}

export async function consumeApprovedApprovals(
  tx: Prisma.TransactionClient,
  versionId: string,
) {
  await tx.approvalRequest.updateMany({
    where: {
      configurationVersionId: versionId,
      status: "APPROVED",
    },
    data: {
      status: "CONSUMED",
      resolutionNote: "Approval consumed by production publish.",
      resolvedAt: new Date(),
    },
  });
}

export function approvalStatus(value: string): ApprovalStatus {
  return value as ApprovalStatus;
}
