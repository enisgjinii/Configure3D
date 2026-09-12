import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, Link, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import {
  APPROVAL_KINDS,
  APPROVAL_KIND_COPY,
  approvalStatusLabel,
  type ApprovalKind,
  type ApprovalStatus,
} from "../saas/approval";
import {
  cancelApprovalRequest,
  canReviewApproval,
  createApprovalRequest,
  reviewApprovalRequest,
} from "../saas/approval.server";
import { ensureTeamMember, requireTeamPermission } from "../saas/team.server";
import { roleHasPermission, TEAM_ROLE_COPY } from "../saas/team";

function qaValid(report: unknown) {
  if (!report || typeof report !== "object") return false;
  return (report as { valid?: unknown }).valid === true;
}

function tone(status: ApprovalStatus) {
  if (status === "APPROVED" || status === "CONSUMED") return "is-success";
  if (status === "PENDING") return "is-info";
  if (status === "REJECTED") return "is-danger";
  return "";
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const member = await ensureTeamMember(session);
  const [products, requests] = await Promise.all([
    prisma.configuratorProduct.findMany({
      where: { shop: session.shop },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        shopifyHandle: true,
        versions: {
          where: { stage: "DRAFT" },
          orderBy: { versionNumber: "desc" },
          take: 1,
          select: {
            id: true,
            versionNumber: true,
            qaReport: true,
            updatedAt: true,
          },
        },
      },
      take: 100,
    }),
    prisma.approvalRequest.findMany({
      where: { shop: session.shop },
      orderBy: { createdAt: "desc" },
      take: 150,
    }),
  ]);

  const latest = new Map<string, (typeof requests)[number]>();
  for (const request of requests) {
    const key = `${request.configurationVersionId}:${request.kind}`;
    if (!latest.has(key)) latest.set(key, request);
  }
  const productTitles = new Map(
    products.map((product) => [product.id, product.title]),
  );

  return {
    role: member.role,
    roleLabel: TEAM_ROLE_COPY[member.role].label,
    memberId: member.id,
    canRequest: roleHasPermission(member.role, "approval:request"),
    canReviewPricing: canReviewApproval(member.role, "PRICING"),
    canReviewPublish: canReviewApproval(member.role, "PUBLISH"),
    products: products
      .filter((product) => product.versions[0])
      .map((product) => {
        const draft = product.versions[0]!;
        return {
          id: product.id,
          title: product.title,
          shopifyHandle: product.shopifyHandle,
          draft: {
            id: draft.id,
            versionNumber: draft.versionNumber,
            qaValid: qaValid(draft.qaReport),
            updatedAt: draft.updatedAt.toISOString(),
          },
          approvals: Object.fromEntries(
            APPROVAL_KINDS.map((kind) => {
              const request = latest.get(`${draft.id}:${kind}`);
              return [
                kind,
                request
                  ? {
                      id: request.id,
                      status: request.status as ApprovalStatus,
                      requestedBy: request.requestedByLabel,
                      requestedAt: request.requestedAt.toISOString(),
                    }
                  : null,
              ];
            }),
          ) as Record<
            ApprovalKind,
            {
              id: string;
              status: ApprovalStatus;
              requestedBy: string | null;
              requestedAt: string;
            } | null
          >,
        };
      }),
    requests: requests.map((request) => ({
      id: request.id,
      productId: request.configuratorProductId,
      productTitle:
        productTitles.get(request.configuratorProductId) ??
        "Configurator product",
      versionId: request.configurationVersionId,
      kind: request.kind as ApprovalKind,
      status: request.status as ApprovalStatus,
      requestedByMemberId: request.requestedByMemberId,
      requestedByLabel: request.requestedByLabel,
      requestNote: request.requestNote,
      requestedAt: request.requestedAt.toISOString(),
      resolvedByLabel: request.resolvedByLabel,
      resolutionNote: request.resolutionNote,
      resolvedAt: request.resolvedAt?.toISOString() ?? null,
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const actor = await ensureTeamMember(session);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  try {
    if (intent === "request") {
      await requireTeamPermission(session, "approval:request");
      const kind = String(form.get("kind") ?? "") as ApprovalKind;
      if (!APPROVAL_KINDS.includes(kind))
        throw new Error("Choose a review type.");
      const result = await createApprovalRequest({
        shop: session.shop,
        productId: String(form.get("productId") ?? ""),
        versionId: String(form.get("versionId") ?? ""),
        kind,
        actor,
        note: String(form.get("note") ?? ""),
      });
      return Response.json({
        ok: true,
        message: result.reused
          ? `${APPROVAL_KIND_COPY[kind].label} is already waiting for review.`
          : `${APPROVAL_KIND_COPY[kind].label} requested.`,
      });
    }
    if (intent === "approve" || intent === "reject") {
      const requestId = String(form.get("requestId") ?? "");
      const result = await reviewApprovalRequest({
        shop: session.shop,
        requestId,
        actor,
        decision: intent === "approve" ? "APPROVED" : "REJECTED",
        note: String(form.get("note") ?? ""),
      });
      return Response.json({
        ok: true,
        message:
          result.status === "APPROVED"
            ? "Review approved for this exact draft."
            : "Changes requested. The requester can update the draft and request review again.",
      });
    }
    if (intent === "cancel") {
      await cancelApprovalRequest({
        shop: session.shop,
        requestId: String(form.get("requestId") ?? ""),
        actor,
      });
      return Response.json({ ok: true, message: "Review request cancelled." });
    }
    throw new Error("Unsupported approval action.");
  } catch (caught) {
    if (caught instanceof Response) return caught;
    return Response.json(
      {
        ok: false,
        error:
          caught instanceof Error ? caught.message : "Approval action failed.",
      },
      { status: 400 },
    );
  }
};

export default function ApprovalsPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData() as
    { ok: boolean; message?: string; error?: string } | undefined;
  const pending = data.requests.filter(
    (request) => request.status === "PENDING",
  );
  const history = data.requests.filter(
    (request) => request.status !== "PENDING",
  );

  return (
    <s-page heading="Approvals" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-wide">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Review before it matters</div>
            <h2>Price checks and go-live reviews</h2>
            <p>
              Every approval is tied to the exact Product Graph fingerprint. If
              someone edits the draft afterwards, the approval becomes stale
              automatically and cannot unlock an outdated publish.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-info">
              Your role · {data.roleLabel}
            </span>
            <span className="c3d-resource-pill">{pending.length} waiting</span>
          </div>
        </header>

        {actionData && (
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>{actionData.message ?? actionData.error}</s-paragraph>
          </s-banner>
        )}

        {data.canRequest && (
          <section className="c3d-resource-card">
            <div className="c3d-resource-card-head">
              <div>
                <div className="c3d-resource-eyebrow">Ask for review</div>
                <h3>What do you need checked?</h3>
                <p>
                  Pricing review goes to Pricing or Owner. Publish review goes
                  to Owner and requires the draft to pass QA first.
                </p>
              </div>
            </div>
            <div className="c3d-approval-product-grid">
              {data.products.map((product) => (
                <article key={product.id} className="c3d-approval-product">
                  <header>
                    <div>
                      <strong>{product.title}</strong>
                      <small>
                        Draft v{product.draft.versionNumber} ·{" "}
                        {product.draft.qaValid ? "QA ready" : "QA needs work"}
                      </small>
                    </div>
                    <Link to={`/app/products/${product.id}`} prefetch="intent">
                      Open →
                    </Link>
                  </header>
                  <div className="c3d-approval-status-pair">
                    {APPROVAL_KINDS.map((kind) => {
                      const request = product.approvals[kind];
                      return (
                        <span key={kind}>
                          <small>{APPROVAL_KIND_COPY[kind].label}</small>
                          <strong>
                            {request
                              ? approvalStatusLabel(request.status)
                              : "Not requested"}
                          </strong>
                        </span>
                      );
                    })}
                  </div>
                  <div className="c3d-approval-request-actions">
                    {APPROVAL_KINDS.map((kind) => (
                      <Form method="post" key={kind}>
                        <input type="hidden" name="intent" value="request" />
                        <input type="hidden" name="kind" value={kind} />
                        <input
                          type="hidden"
                          name="productId"
                          value={product.id}
                        />
                        <input
                          type="hidden"
                          name="versionId"
                          value={product.draft.id}
                        />
                        <input
                          type="text"
                          name="note"
                          placeholder={
                            kind === "PRICING"
                              ? "Optional note for pricing…"
                              : "Optional go-live note…"
                          }
                        />
                        <s-button
                          type="submit"
                          variant={kind === "PUBLISH" ? "primary" : "tertiary"}
                          disabled={
                            kind === "PUBLISH" && !product.draft.qaValid
                          }
                        >
                          {APPROVAL_KIND_COPY[kind].requestLabel}
                        </s-button>
                      </Form>
                    ))}
                  </div>
                </article>
              ))}
              {!data.products.length && (
                <div className="c3d-resource-empty">
                  No draft products are available for review yet.
                </div>
              )}
            </div>
          </section>
        )}

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Inbox</div>
              <h3>Waiting for review</h3>
              <p>Review only the exact draft that was requested.</p>
            </div>
          </div>
          <div className="c3d-approval-list">
            {pending.map((request) => {
              const canReview =
                request.kind === "PRICING"
                  ? data.canReviewPricing
                  : data.canReviewPublish;
              const canCancel =
                request.requestedByMemberId === data.memberId ||
                data.role === "OWNER";
              return (
                <article key={request.id} className="c3d-approval-row">
                  <div>
                    <span className="c3d-resource-pill is-info">
                      {APPROVAL_KIND_COPY[request.kind].label}
                    </span>
                    <strong>{request.productTitle}</strong>
                    <small>
                      Requested by {request.requestedByLabel ?? "team member"} ·{" "}
                      {new Date(request.requestedAt).toLocaleString()}
                    </small>
                    {request.requestNote && <p>{request.requestNote}</p>}
                  </div>
                  {canReview ? (
                    <div className="c3d-approval-review-actions">
                      <Form method="post">
                        <input type="hidden" name="intent" value="approve" />
                        <input
                          type="hidden"
                          name="requestId"
                          value={request.id}
                        />
                        <input
                          type="text"
                          name="note"
                          placeholder="Optional review note…"
                        />
                        <s-button type="submit" variant="primary">
                          Approve
                        </s-button>
                      </Form>
                      <Form method="post">
                        <input type="hidden" name="intent" value="reject" />
                        <input
                          type="hidden"
                          name="requestId"
                          value={request.id}
                        />
                        <input
                          type="text"
                          name="note"
                          placeholder="What should change?"
                          required
                        />
                        <s-button
                          type="submit"
                          variant="tertiary"
                          tone="critical"
                        >
                          Changes needed
                        </s-button>
                      </Form>
                    </div>
                  ) : canCancel ? (
                    <Form method="post">
                      <input type="hidden" name="intent" value="cancel" />
                      <input
                        type="hidden"
                        name="requestId"
                        value={request.id}
                      />
                      <s-button type="submit" variant="tertiary">
                        Cancel request
                      </s-button>
                    </Form>
                  ) : (
                    <small className="c3d-approval-waiting">
                      Waiting for an authorized reviewer
                    </small>
                  )}
                </article>
              );
            })}
            {!pending.length && (
              <div className="c3d-resource-empty">
                Nothing is waiting for review.
              </div>
            )}
          </div>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">History</div>
              <h3>Recent decisions</h3>
            </div>
          </div>
          <div className="c3d-approval-history">
            {history.slice(0, 60).map((request) => (
              <div key={request.id}>
                <span>
                  <strong>{request.productTitle}</strong>
                  <small>{APPROVAL_KIND_COPY[request.kind].label}</small>
                </span>
                <span className={`c3d-resource-pill ${tone(request.status)}`}>
                  {approvalStatusLabel(request.status)}
                </span>
                <small>
                  {request.resolvedByLabel
                    ? `By ${request.resolvedByLabel}`
                    : (request.requestedByLabel ?? "Team")}
                </small>
                <small>{request.resolutionNote ?? "—"}</small>
              </div>
            ))}
            {!history.length && (
              <div className="c3d-resource-empty">No approval history yet.</div>
            )}
          </div>
        </section>
      </div>
    </s-page>
  );
}
