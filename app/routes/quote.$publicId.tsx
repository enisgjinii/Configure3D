import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import prisma from "../db.server";
import { invalidateAdminRouteData } from "../lib/admin-route-cache.server";
import {
  effectiveQuoteStatus,
  quoteBomItems,
  quoteProductName,
} from "../saas/quote.server";
import "../quote.css";

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const publicId = params.publicId;
  if (!publicId || !/^[A-Za-z0-9_-]{20,64}$/.test(publicId)) {
    throw new Response("Quote not found", { status: 404 });
  }
  const quote = await prisma.quoteRequest.findUnique({ where: { publicId } });
  if (!quote) throw new Response("Quote not found", { status: 404 });
  return {
    quote: {
      publicId: quote.publicId,
      status: effectiveQuoteStatus(quote),
      customerLabel: quote.customerLabel,
      currency: quote.currency,
      subtotal: quote.subtotal,
      total: quote.total,
      notes: quote.notes,
      productName: quoteProductName(quote.configuration),
      bom: quoteBomItems(quote.bom).slice(0, 24),
      createdAt: quote.createdAt.toISOString(),
      expiresAt: quote.expiresAt?.toISOString() ?? null,
    },
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const publicId = params.publicId;
  if (!publicId || !/^[A-Za-z0-9_-]{20,64}$/.test(publicId)) {
    throw new Response("Quote not found", { status: 404 });
  }
  const quote = await prisma.quoteRequest.findUnique({ where: { publicId } });
  if (!quote) throw new Response("Quote not found", { status: 404 });
  const effective = effectiveQuoteStatus(quote);
  if (effective === "EXPIRED" || effective === "CONVERTED") {
    return Response.json(
      {
        ok: false,
        error:
          effective === "EXPIRED"
            ? "This quote has expired. Contact the merchant for a refreshed quote."
            : "This quote has already been converted and can no longer be changed here.",
      },
      { status: 409 },
    );
  }
  const form = await request.formData();
  const decision = String(form.get("decision") ?? "");
  if (!new Set(["ACCEPTED", "DECLINED"]).has(decision)) {
    return Response.json(
      { ok: false, error: "Invalid quote decision." },
      { status: 400 },
    );
  }
  await prisma.quoteRequest.update({
    where: { id: quote.id },
    data: { status: decision },
  });
  await prisma.auditLog.create({
    data: {
      shop: quote.shop,
      actor: `quote-link:${quote.publicId}`,
      action: "quote.customer_decision",
      entityType: "QuoteRequest",
      entityId: quote.id,
      before: { status: quote.status },
      after: { status: decision },
    },
  });
  invalidateAdminRouteData(quote.shop);
  return Response.json({
    ok: true,
    message:
      decision === "ACCEPTED"
        ? "Quote accepted. The merchant can now continue the sales handoff."
        : "Quote declined. The merchant will see this decision in Configure3D.",
  });
};

export default function PublicQuote() {
  const { quote } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>() as
    { ok?: boolean; message?: string; error?: string } | undefined;
  const canDecide = !["EXPIRED", "CONVERTED"].includes(quote.status);
  return (
    <main className="c3d-quote-public-shell">
      <article className="c3d-quote-public-card">
        <header className="c3d-quote-public-head">
          <div>
            <a href="/" className="c3d-quote-public-brand">
              Configure3D
            </a>
            <span>CONFIGURATION QUOTE</span>
            <h1>{quote.productName}</h1>
            <p>
              Quote {quote.publicId.slice(0, 12)}…
              {quote.customerLabel
                ? ` · prepared for ${quote.customerLabel}`
                : ""}
            </p>
          </div>
          <div
            className={`c3d-quote-public-status is-${quote.status.toLowerCase()}`}
          >
            {quote.status}
          </div>
        </header>

        {actionData && (
          <div
            className={`c3d-quote-public-message ${actionData.ok ? "is-success" : "is-error"}`}
          >
            {actionData.message ?? actionData.error}
          </div>
        )}

        <section className="c3d-quote-public-total">
          <span>Total</span>
          <strong>
            {new Intl.NumberFormat(undefined, {
              style: "currency",
              currency: quote.currency,
            }).format(quote.total)}
          </strong>
          <small>
            Created {new Date(quote.createdAt).toLocaleDateString()}
            {quote.expiresAt
              ? ` · valid until ${new Date(quote.expiresAt).toLocaleDateString()}`
              : ""}
          </small>
        </section>

        {quote.notes && (
          <section className="c3d-quote-public-section">
            <span>Merchant notes</span>
            <p>{quote.notes}</p>
          </section>
        )}

        {quote.bom.length > 0 && (
          <section className="c3d-quote-public-section">
            <span>Configuration / production summary</span>
            <div className="c3d-quote-public-bom">
              {quote.bom.map((item, index) => (
                <div key={`${item.sku ?? item.name ?? "item"}-${index}`}>
                  <strong>{item.name ?? "Component"}</strong>
                  <small>{item.sku ?? "No SKU"}</small>
                  <b>× {item.quantity ?? 1}</b>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="c3d-quote-public-actions">
          <a
            href={`/quote/${quote.publicId}/pdf`}
            target="_blank"
            rel="noreferrer"
          >
            Download PDF ↓
          </a>
          {canDecide && (
            <div>
              <Form method="post">
                <input type="hidden" name="decision" value="DECLINED" />
                <button type="submit" className="is-secondary">
                  Decline
                </button>
              </Form>
              <Form method="post">
                <input type="hidden" name="decision" value="ACCEPTED" />
                <button type="submit">Accept quote</button>
              </Form>
            </div>
          )}
        </section>

        {quote.status === "EXPIRED" && (
          <p className="c3d-quote-public-footnote">
            This quote is past its validity date. Contact the merchant for a new
            quote before making a decision.
          </p>
        )}
        <p className="c3d-quote-public-footnote">
          This page is generated from the immutable Configure3D snapshot stored
          when the quote was created. Internal sales notes and customer email
          are never exposed here.
        </p>
      </article>
    </main>
  );
}
