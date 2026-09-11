import { randomBytes } from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { productGraphSchema, type ProductGraph } from "../domain/product-graph";
import { buildBom } from "../saas/bom";
import { HelpTip } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import {
  invalidateAdminRouteData,
  loadAdminRouteData,
} from "../lib/admin-route-cache.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cached = await loadAdminRouteData(
    session.shop,
    "quotes",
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
    8_000,
  );
  const [quotes, products] = cached.value;
  return {
    quotes: quotes.map((q) => ({
      ...q,
      createdAt: q.createdAt.toISOString(),
      updatedAt: q.updatedAt.toISOString(),
    })),
    products,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const productId = String(form.get("productId") ?? "");
  const product = await prisma.configuratorProduct.findFirst({
    where: { id: productId, shop: session.shop },
    include: {
      activeVersion: true,
      versions: { orderBy: { versionNumber: "desc" }, take: 1 },
    },
  });
  if (!product)
    return Response.json(
      { ok: false, error: "Choose a valid product." },
      { status: 400 },
    );
  const source = product.activeVersion ?? product.versions[0];
  if (!source)
    return Response.json(
      { ok: false, error: "Product has no configuration version." },
      { status: 409 },
    );
  const graph = productGraphSchema.parse(source.graph) as ProductGraph;
  const basePrice =
    graph.pricing.base.type === "literal" ? graph.pricing.base.value : 0;
  const quote = await prisma.quoteRequest.create({
    data: {
      shop: session.shop,
      configuratorProductId: product.id,
      publicId: randomBytes(6).toString("base64url"),
      customerLabel: String(form.get("customerLabel") ?? "").trim() || null,
      customerEmail: String(form.get("customerEmail") ?? "").trim() || null,
      currency: graph.pricing.currency,
      subtotal: basePrice,
      total: basePrice,
      configuration: graph as unknown as Prisma.InputJsonValue,
      bom: buildBom(graph) as unknown as Prisma.InputJsonValue,
      notes: String(form.get("notes") ?? "").trim() || null,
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
      },
    },
  });
  invalidateAdminRouteData(session.shop);
  return Response.json({
    ok: true,
    message: `Quote ${quote.publicId} created.`,
  });
};

export default function QuotesPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>() as
    { ok?: boolean; message?: string; error?: string } | undefined;
  return (
    <s-page heading="Quotes" inlineSize="large">
      <div className="c3d-resource-page">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">Sales operations</div>
            <h2>
              Configuration quotes{" "}
              <HelpTip label="Configuration quotes">
                Each quote snapshots the current versioned Product Graph and
                generated BOM so later product edits do not silently rewrite the
                original quote structure.
              </HelpTip>
            </h2>
            <p>
              Create reproducible quotes tied to the versioned Product Graph and
              production BOM.
            </p>
          </div>
        </header>
        {actionData && (
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>{actionData.message ?? actionData.error}</s-paragraph>
          </s-banner>
        )}
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">New quote</div>
              <h3>
                Create merchant quote{" "}
                <HelpTip label="Quote creation">
                  The first quote version uses the Product Graph base price and
                  BOM. Status workflow, branded PDF, expiry, and share links are
                  on the roadmap.
                </HelpTip>
              </h3>
            </div>
          </div>
          <Form method="post">
            <div className="c3d-quote-form">
              <label>
                Product
                <select name="productId" required>
                  {data.products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Customer / company
                <input name="customerLabel" />
              </label>
              <label>
                Email
                <input name="customerEmail" type="email" />
              </label>
              <label>
                Notes
                <input name="notes" />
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
              <div className="c3d-resource-eyebrow">History</div>
              <h3>Recent quotes</h3>
            </div>
          </div>
          <div className="c3d-resource-list">
            {data.quotes.map((quote) => (
              <div className="c3d-resource-row" key={quote.id}>
                <span className="c3d-resource-row-main">
                  <strong>
                    {quote.customerLabel ?? `Quote ${quote.publicId}`}
                  </strong>
                  <small>{quote.customerEmail ?? quote.publicId}</small>
                </span>
                <span className="c3d-resource-cell">
                  <small>Status</small>
                  <span>{quote.status}</span>
                </span>
                <span className="c3d-resource-cell">
                  <small>Total</small>
                  <span>
                    {new Intl.NumberFormat(undefined, {
                      style: "currency",
                      currency: quote.currency,
                    }).format(quote.total)}
                  </span>
                </span>
                <span className="c3d-resource-cell">
                  <small>Updated</small>
                  <span>{new Date(quote.updatedAt).toLocaleDateString()}</span>
                </span>
              </div>
            ))}
          </div>
        </section>
        <NextStepCard
          title="Turn quotes into a complete sales workflow"
          description="The next quote milestone adds branded PDF export, expiry, share links, approval status, and conversion into a configured cart/order."
          href="/app/roadmap"
          action="View quote roadmap"
          secondaryHref="/app/production"
          secondaryAction="Review BOM output"
        />
      </div>
    </s-page>
  );
}
