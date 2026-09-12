import { randomBytes } from "node:crypto";
import type {
  ActionFunctionArgs,
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import type { Prisma } from "@prisma/client";
import { buildDecisionLens } from "@configure3d/core/decision-intelligence";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import { productGraphSchema, type ProductGraph } from "../domain/product-graph";
import { buildBom } from "../saas/bom";
import { dispatchDeveloperWebhook } from "../saas/developer-platform.server";
import {
  effectiveQuoteStatus,
  quoteBomItems,
  quoteProductName,
  QUOTE_STATUSES,
  type QuoteStatus,
} from "../saas/quote.server";
import { HelpTip } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import {
  invalidateAdminRouteData,
  loadAdminRouteData,
} from "../lib/admin-route-cache.server";
import { loadClientRouteData } from "../lib/client-route-cache";

function validStatus(value: string): value is QuoteStatus {
  return QUOTE_STATUSES.includes(value as QuoteStatus);
}

function quoteTone(status: string) {
  if (["ACCEPTED", "CONVERTED"].includes(status)) return "is-success";
  if (["DECLINED", "EXPIRED"].includes(status)) return "is-danger";
  if (status === "SENT") return "is-info";
  return "";
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const origin = new URL(request.url).origin;
  const cached = await loadAdminRouteData(
    session.shop,
    "quotes-v2",
    () =>
      Promise.all([
        prisma.quoteRequest.findMany({
          where: { shop: session.shop },
          orderBy: { updatedAt: "desc" },
          take: 100,
        }),
        prisma.configuratorProduct.findMany({
          where: { shop: session.shop },
          orderBy: { title: "asc" },
          select: { id: true, title: true },
        }),
      ]),
    20_000,
  );
  const [quotes, products] = cached.value;
  return {
    origin,
    quotes: quotes.map((quote) => ({
      ...quote,
      effectiveStatus: effectiveQuoteStatus(quote),
      productName: quoteProductName(quote.configuration),
      bomCount: quoteBomItems(quote.bom).length,
      createdAt: quote.createdAt.toISOString(),
      updatedAt: quote.updatedAt.toISOString(),
      expiresAt: quote.expiresAt?.toISOString() ?? null,
      convertedAt: quote.convertedAt?.toISOString() ?? null,
    })),
    products,
  };
};

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("quotes-v2", () => serverLoader(), 15_000, 90_000);

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  await requireTeamPermission(session, "quotes");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "create");

  if (intent === "create") {
    const productId = String(form.get("productId") ?? "");
    const product = await prisma.configuratorProduct.findFirst({
      where: { id: productId, shop: session.shop },
      include: {
        activeVersion: true,
        versions: { orderBy: { versionNumber: "desc" }, take: 1 },
      },
    });
    if (!product) {
      return Response.json(
        { ok: false, error: "Choose a valid product." },
        { status: 400 },
      );
    }
    const source = product.activeVersion ?? product.versions[0];
    if (!source) {
      return Response.json(
        { ok: false, error: "Product has no configuration version." },
        { status: 409 },
      );
    }
    const graph = productGraphSchema.parse(source.graph) as ProductGraph;
    const decision = buildDecisionLens(graph);
    const expiresInDays = Math.max(
      1,
      Math.min(90, Number(form.get("expiresInDays") ?? 14) || 14),
    );
    const quote = await prisma.quoteRequest.create({
      data: {
        shop: session.shop,
        configuratorProductId: product.id,
        publicId: randomBytes(16).toString("base64url"),
        status: "DRAFT",
        customerLabel: String(form.get("customerLabel") ?? "").trim() || null,
        customerEmail: String(form.get("customerEmail") ?? "").trim() || null,
        currency: graph.pricing.currency,
        subtotal: decision.baselinePrice,
        total: decision.baselinePrice,
        configuration: graph as unknown as Prisma.InputJsonValue,
        bom: buildBom(graph) as unknown as Prisma.InputJsonValue,
        notes: String(form.get("notes") ?? "").trim() || null,
        internalNotes: String(form.get("internalNotes") ?? "").trim() || null,
        expiresAt: new Date(Date.now() + expiresInDays * 86400000),
      },
    });
    await prisma.auditLog.create({
      data: {
        shop: session.shop,
        actor: session.shop,
        action: "quote.created",
        entityType: "QuoteRequest",
        entityId: quote.id,
        after: {
          publicId: quote.publicId,
          total: quote.total,
          currency: quote.currency,
          expiresAt: quote.expiresAt?.toISOString() ?? null,
        },
      },
    });
    invalidateAdminRouteData(session.shop);
    await dispatchDeveloperWebhook({
      shop: session.shop,
      eventType: "quote.created",
      payload: {
        quoteId: quote.id,
        publicId: quote.publicId,
        productId: product.id,
        status: quote.status,
        currency: quote.currency,
        total: quote.total,
        expiresAt: quote.expiresAt?.toISOString() ?? null,
      },
    });
    return Response.json({
      ok: true,
      message: `Quote ${quote.publicId} created with a ${expiresInDays}-day validity window.`,
    });
  }

  const quoteId = String(form.get("quoteId") ?? "");
  const quote = await prisma.quoteRequest.findFirst({
    where: { id: quoteId, shop: session.shop },
  });
  if (!quote) {
    return Response.json(
      { ok: false, error: "Quote not found." },
      { status: 404 },
    );
  }

  if (intent === "set-status") {
    const status = String(form.get("status") ?? "");
    if (!validStatus(status)) {
      return Response.json(
        { ok: false, error: "Invalid quote status." },
        { status: 400 },
      );
    }
    const updated = await prisma.quoteRequest.update({
      where: { id: quote.id },
      data: {
        status,
        convertedAt: status === "CONVERTED" ? new Date() : quote.convertedAt,
      },
    });
    await prisma.auditLog.create({
      data: {
        shop: session.shop,
        actor: session.shop,
        action: "quote.status_changed",
        entityType: "QuoteRequest",
        entityId: quote.id,
        before: { status: quote.status },
        after: { status: updated.status },
      },
    });
    invalidateAdminRouteData(session.shop);
    return Response.json({
      ok: true,
      message:
        status === "CONVERTED"
          ? "Quote marked converted. The immutable quote snapshot remains available for sales/order handoff."
          : `Quote status changed to ${status.toLowerCase()}.`,
    });
  }

  if (intent === "update-details") {
    const expiryRaw = String(form.get("expiresAt") ?? "").trim();
    const expiresAt = expiryRaw ? new Date(`${expiryRaw}T23:59:59.999Z`) : null;
    if (expiresAt && Number.isNaN(expiresAt.getTime())) {
      return Response.json(
        { ok: false, error: "Invalid expiry date." },
        { status: 400 },
      );
    }
    await prisma.quoteRequest.update({
      where: { id: quote.id },
      data: {
        notes: String(form.get("notes") ?? "").trim() || null,
        internalNotes: String(form.get("internalNotes") ?? "").trim() || null,
        expiresAt,
      },
    });
    invalidateAdminRouteData(session.shop);
    return Response.json({ ok: true, message: "Quote details updated." });
  }

  return Response.json(
    { ok: false, error: "Unknown quote action." },
    { status: 400 },
  );
};

export default function QuotesPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>() as
    { ok?: boolean; message?: string; error?: string } | undefined;
  const counts = Object.fromEntries(
    ["DRAFT", "SENT", "ACCEPTED", "DECLINED", "CONVERTED", "EXPIRED"].map(
      (status) => [
        status,
        data.quotes.filter((quote) => quote.effectiveStatus === status).length,
      ],
    ),
  );

  return (
    <s-page heading="Quotes" inlineSize="large">
      <div className="c3d-resource-page c3d-layout-wide">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Sales operations</div>
            <h2>
              Configuration quote workflow{" "}
              <HelpTip label="Quote workflow v2">
                Quotes are immutable product snapshots for reproducible pricing
                and BOM output. Customer-facing links never expose internal
                notes or customer email addresses.
              </HelpTip>
            </h2>
            <p>
              Create, share, approve, export, expire, and hand off versioned
              configuration quotes without rewriting the original snapshot.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-info">
              {data.quotes.length} total
            </span>
            <span className="c3d-resource-pill is-success">
              {counts.ACCEPTED + counts.CONVERTED} won
            </span>
          </div>
        </header>

        {actionData && (
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>{actionData.message ?? actionData.error}</s-paragraph>
          </s-banner>
        )}

        <div className="c3d-resource-kpis">
          {[
            ["Draft", counts.DRAFT],
            ["Sent", counts.SENT],
            ["Accepted", counts.ACCEPTED],
            ["Converted", counts.CONVERTED],
          ].map(([label, value]) => (
            <div className="c3d-resource-kpi" key={String(label)}>
              <span>{label}</span>
              <strong>{value}</strong>
              <small>Quote lifecycle</small>
            </div>
          ))}
        </div>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">New quote</div>
              <h3>Create reproducible quote snapshot</h3>
              <p>
                The total uses the authoritative default-state pricing engine,
                and the BOM/configuration are frozen into the quote record.
              </p>
            </div>
          </div>
          <Form method="post">
            <input type="hidden" name="intent" value="create" />
            <div className="c3d-quote-form c3d-quote-form-v2">
              <label>
                Product
                <select name="productId" required>
                  {data.products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Customer / company
                <input name="customerLabel" />
              </label>
              <label>
                Email (private)
                <input name="customerEmail" type="email" />
              </label>
              <label>
                Valid for
                <select name="expiresInDays" defaultValue="14">
                  <option value="7">7 days</option>
                  <option value="14">14 days</option>
                  <option value="30">30 days</option>
                  <option value="60">60 days</option>
                </select>
              </label>
              <label className="is-wide">
                Customer-facing notes
                <input
                  name="notes"
                  placeholder="Delivery, scope, commercial notes…"
                />
              </label>
              <label className="is-wide">
                Internal notes
                <input
                  name="internalNotes"
                  placeholder="Sales context — never shown on the public quote"
                />
              </label>
              <s-button type="submit" variant="primary">
                Create quote
              </s-button>
            </div>
          </Form>
        </section>

        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Pipeline</div>
              <h3>Quote lifecycle</h3>
              <p>
                Status, expiry, share links, PDF, notes, and conversion handoff.
              </p>
            </div>
          </div>
          {data.quotes.length ? (
            <div className="c3d-quote-list-v2">
              {data.quotes.map((quote) => {
                const shareUrl = `${data.origin}/quote/${quote.publicId}`;
                const expiryDate = quote.expiresAt
                  ? quote.expiresAt.slice(0, 10)
                  : "";
                return (
                  <details className="c3d-quote-card-v2" key={quote.id}>
                    <summary>
                      <span className="c3d-quote-summary-main">
                        <strong>
                          {quote.customerLabel ?? quote.productName}
                        </strong>
                        <small>
                          {quote.productName} · {quote.publicId.slice(0, 10)}… ·{" "}
                          {quote.bomCount} BOM items
                        </small>
                      </span>
                      <span
                        className={`c3d-resource-pill ${quoteTone(quote.effectiveStatus)}`}
                      >
                        {quote.effectiveStatus}
                      </span>
                      <span className="c3d-quote-total">
                        {new Intl.NumberFormat(undefined, {
                          style: "currency",
                          currency: quote.currency,
                        }).format(quote.total)}
                      </span>
                      <span className="c3d-resource-arrow">⌄</span>
                    </summary>
                    <div className="c3d-quote-detail-v2">
                      <div className="c3d-quote-actions-v2">
                        <a href={shareUrl} target="_blank" rel="noreferrer">
                          Open share link ↗
                        </a>
                        <a
                          href={`/quote/${quote.publicId}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Download PDF ↓
                        </a>
                        <code>{shareUrl}</code>
                      </div>

                      <div className="c3d-quote-status-actions">
                        {["SENT", "ACCEPTED", "DECLINED", "CONVERTED"].map(
                          (status) => (
                            <Form method="post" key={status}>
                              <input
                                type="hidden"
                                name="intent"
                                value="set-status"
                              />
                              <input
                                type="hidden"
                                name="quoteId"
                                value={quote.id}
                              />
                              <input
                                type="hidden"
                                name="status"
                                value={status}
                              />
                              <s-button
                                type="submit"
                                variant={
                                  quote.status === status
                                    ? "primary"
                                    : "tertiary"
                                }
                              >
                                {status === "CONVERTED"
                                  ? "Mark converted"
                                  : status[0] + status.slice(1).toLowerCase()}
                              </s-button>
                            </Form>
                          ),
                        )}
                      </div>

                      <Form method="post" className="c3d-quote-edit-v2">
                        <input
                          type="hidden"
                          name="intent"
                          value="update-details"
                        />
                        <input type="hidden" name="quoteId" value={quote.id} />
                        <label>
                          Expiry
                          <input
                            type="date"
                            name="expiresAt"
                            defaultValue={expiryDate}
                          />
                        </label>
                        <label>
                          Customer-facing notes
                          <textarea
                            name="notes"
                            defaultValue={quote.notes ?? ""}
                          />
                        </label>
                        <label>
                          Internal notes
                          <textarea
                            name="internalNotes"
                            defaultValue={quote.internalNotes ?? ""}
                          />
                        </label>
                        <s-button type="submit" variant="tertiary">
                          Save quote details
                        </s-button>
                      </Form>

                      <div className="c3d-quote-meta-v2">
                        <span>
                          <small>Customer email</small>
                          <strong>
                            {quote.customerEmail ?? "Not supplied"}
                          </strong>
                        </span>
                        <span>
                          <small>Created</small>
                          <strong>
                            {new Date(quote.createdAt).toLocaleDateString()}
                          </strong>
                        </span>
                        <span>
                          <small>Expires</small>
                          <strong>
                            {quote.expiresAt
                              ? new Date(quote.expiresAt).toLocaleDateString()
                              : "No expiry"}
                          </strong>
                        </span>
                        <span>
                          <small>Conversion</small>
                          <strong>
                            {quote.convertedAt
                              ? new Date(quote.convertedAt).toLocaleString()
                              : "Not handed off"}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </details>
                );
              })}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>No quotes yet</strong>
              <span>Create the first immutable configuration quote above.</span>
            </div>
          )}
        </section>

        <NextStepCard
          title="Quote workflow v2 is active"
          description="Quotes now have status, expiry, public review, PDF export, private notes, customer decisions, and an audited conversion handoff. Actual Shopify Draft Order creation remains intentionally separate until the app requests the required scope and has an exact selected configuration state."
          href="/app/production"
          action="Review production output"
          secondaryHref="/app/roadmap"
          secondaryAction="See platform roadmap"
        />
      </div>
    </s-page>
  );
}
