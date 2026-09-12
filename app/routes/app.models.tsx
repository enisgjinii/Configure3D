import type {
  ActionFunctionArgs,
  ClientLoaderFunctionArgs,
  LoaderFunctionArgs,
} from "react-router";
import { Form, Link, useActionData, useLoaderData } from "react-router";
import { loadClientRouteData } from "../lib/client-route-cache";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import {
  productGraphSchema,
  saveDraftGraph,
  type ProductGraph,
} from "../domain/product-graph";
import { HelpLabel } from "../components/HelpTip";
import { NextStepCard } from "../components/NextStepCard";
import {
  invalidateAdminRouteData,
  loadAdminRouteData,
} from "../lib/admin-route-cache.server";
import type { Prisma } from "@prisma/client";
import {
  getShopifyGenericFile,
  uploadGlbToShopify,
} from "../saas/shopify-file.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const cached = await loadAdminRouteData(
    session.shop,
    "models",
    () =>
      prisma.modelAsset.findMany({
        where: { configuratorProduct: { shop: session.shop } },
        orderBy: { updatedAt: "desc" },
        take: 150,
        select: {
          id: true,
          originalFilename: true,
          sourceUrl: true,
          sizeBytes: true,
          status: true,
          isOriginal: true,
          shopifyFileId: true,
          optimizationReport: true,
          updatedAt: true,
          configuratorProduct: { select: { id: true, title: true } },
        },
      }),
    60_000,
  );
  const assets = cached.value;
  return {
    assets: assets.map((asset) => ({
      ...asset,
      updatedAt: asset.updatedAt.toISOString(),
    })),
    totalBytes: assets.reduce((sum, asset) => sum + (asset.sizeBytes ?? 0), 0),
    originalCount: assets.filter((asset) => asset.isOriginal).length,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  await requireTeamPermission(session, "design");
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const assetId = String(form.get("assetId") ?? "");
  const asset = await prisma.modelAsset.findFirst({
    where: {
      id: assetId,
      configuratorProduct: { shop: session.shop },
    },
    include: {
      configuratorProduct: {
        select: { id: true, title: true, shopifyProductId: true },
      },
    },
  });
  if (!asset) {
    return Response.json(
      { ok: false, error: "Model asset not found." },
      { status: 404 },
    );
  }

  if (intent === "optimize") {
    if (!asset.isOriginal) {
      return Response.json(
        {
          ok: false,
          error: "Only preserved originals can create a new derivative.",
        },
        { status: 400 },
      );
    }
    const source = await fetch(asset.sourceUrl, {
      signal: AbortSignal.timeout(30_000),
    });
    if (!source.ok) {
      return Response.json(
        {
          ok: false,
          error: `Could not download source GLB (${source.status}).`,
        },
        { status: 502 },
      );
    }
    const announcedBytes = Number(
      source.headers.get("content-length") ?? asset.sizeBytes ?? 0,
    );
    if (announcedBytes > 64 * 1024 * 1024) {
      return Response.json(
        {
          ok: false,
          error:
            "Source GLB is over the 64 MB server optimization safety limit.",
        },
        { status: 413 },
      );
    }
    const input = new Uint8Array(await source.arrayBuffer());
    if (input.byteLength > 64 * 1024 * 1024) {
      return Response.json(
        {
          ok: false,
          error:
            "Source GLB is over the 64 MB server optimization safety limit.",
        },
        { status: 413 },
      );
    }
    const { optimizeGlbBytes } = await import("../saas/model-optimizer.server");
    const optimized = await optimizeGlbBytes(input, { maxTextureSize: 2048 });
    if (!optimized.report.worthUsing) {
      await prisma.modelAsset.update({
        where: { id: asset.id },
        data: {
          optimizationReport: JSON.parse(
            JSON.stringify({
              ...optimized.report,
              decision: "source-retained",
            }),
          ) as Prisma.InputJsonValue,
        },
      });
      invalidateAdminRouteData(session.shop);
      return Response.json({
        ok: true,
        message: `Source retained: optimization candidate was ${optimized.report.reductionPercent}% different and did not pass the minimum improvement gate.`,
      });
    }
    const stem = asset.originalFilename.replace(/\.glb$/i, "") || "model";
    const filename = `${stem}-optimized.glb`;
    const uploaded = await uploadGlbToShopify({
      admin,
      filename,
      bytes: optimized.bytes,
      alt: `Configure3D optimized runtime model for ${asset.configuratorProduct.title}`,
    });
    const reportJson = JSON.parse(
      JSON.stringify(optimized.report),
    ) as Prisma.InputJsonValue;
    const derivative = await prisma.modelAsset.create({
      data: {
        configuratorProductId: asset.configuratorProductId,
        shopifyFileId: uploaded.id,
        sourceUrl: uploaded.url ?? uploaded.resourceUrl,
        originalFilename: filename,
        sizeBytes: optimized.bytes.byteLength,
        status: uploaded.url
          ? "READY"
          : uploaded.status === "FAILED"
            ? "FAILED"
            : "PROCESSING",
        optimizationReport: reportJson,
        isOriginal: false,
      },
    });
    await prisma.modelAsset.update({
      where: { id: asset.id },
      data: {
        optimizationReport: JSON.parse(
          JSON.stringify({
            ...optimized.report,
            derivativeAssetId: derivative.id,
          }),
        ) as Prisma.InputJsonValue,
      },
    });
    await prisma.auditLog.create({
      data: {
        shop: session.shop,
        actor: session.shop,
        action: "model.optimized",
        entityType: "ModelAsset",
        entityId: asset.id,
        after: {
          derivativeAssetId: derivative.id,
          originalBytes: optimized.report.originalBytes,
          optimizedBytes: optimized.report.optimizedBytes,
          reductionPercent: optimized.report.reductionPercent,
        },
      },
    });
    invalidateAdminRouteData(session.shop);
    return Response.json({
      ok: true,
      message: `Optimized derivative created · ${optimized.report.reductionPercent}% smaller. Original preserved.`,
    });
  }

  if (intent === "use-runtime") {
    if (asset.isOriginal || asset.status !== "READY") {
      return Response.json(
        { ok: false, error: "Choose a ready optimized derivative." },
        { status: 400 },
      );
    }
    const draft = await prisma.configurationVersion.findFirst({
      where: {
        configuratorProductId: asset.configuratorProductId,
        stage: "DRAFT",
      },
      orderBy: { versionNumber: "desc" },
      select: { graph: true },
    });
    if (!draft) {
      return Response.json(
        { ok: false, error: "No draft Product Graph exists for this product." },
        { status: 409 },
      );
    }
    const graph = productGraphSchema.parse(draft.graph) as ProductGraph;
    graph.model.sourceUrl = asset.sourceUrl;
    graph.model.originalFilename = asset.originalFilename;
    if (graph.model.report && asset.sizeBytes) {
      graph.model.report.fileSizeBytes = asset.sizeBytes;
    }
    await saveDraftGraph({
      productId: asset.configuratorProductId,
      shop: session.shop,
      graph,
      actor: session.shop,
      summary: `Use optimized runtime derivative ${asset.originalFilename}`,
    });
    await prisma.auditLog.create({
      data: {
        shop: session.shop,
        actor: session.shop,
        action: "model.derivative_selected",
        entityType: "ModelAsset",
        entityId: asset.id,
        after: {
          sourceUrl: asset.sourceUrl,
          filename: asset.originalFilename,
          sizeBytes: asset.sizeBytes,
        },
      },
    });
    invalidateAdminRouteData(session.shop);
    return Response.json({
      ok: true,
      message:
        "Optimized derivative selected in the draft Product Graph. Publish when ready to send it to storefront runtime.",
    });
  }

  if (intent === "refresh-file") {
    if (!asset.shopifyFileId) {
      return Response.json(
        { ok: false, error: "This derivative has no Shopify file ID." },
        { status: 400 },
      );
    }
    const file = await getShopifyGenericFile({
      admin,
      fileId: asset.shopifyFileId,
    });
    if (!file) {
      return Response.json(
        { ok: false, error: "Shopify file record is unavailable." },
        { status: 404 },
      );
    }
    const errors = Array.isArray(file.fileErrors) ? file.fileErrors : [];
    await prisma.modelAsset.update({
      where: { id: asset.id },
      data: {
        status: String(
          file.fileStatus ?? (errors.length ? "FAILED" : asset.status),
        ),
        ...(file.url ? { sourceUrl: String(file.url) } : {}),
        ...(file.originalFileSize
          ? { sizeBytes: Number(file.originalFileSize) }
          : {}),
      },
    });
    invalidateAdminRouteData(session.shop);
    return Response.json({
      ok: true,
      message: file.url
        ? "Optimized derivative is ready on Shopify CDN."
        : "Shopify is still processing this derivative.",
    });
  }

  return Response.json(
    { ok: false, error: "Unknown model action." },
    { status: 400 },
  );
};

function fileSize(bytes: number | null) {
  if (!bytes) return "—";
  const mb = bytes / 1024 / 1024;
  return mb < 0.1 ? `${Math.round(bytes / 1024)} KB` : `${mb.toFixed(1)} MB`;
}

export const clientLoader = ({ serverLoader }: ClientLoaderFunctionArgs) =>
  loadClientRouteData("models", () => serverLoader(), 30000, 120000);

export default function Models() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>() as
    { ok?: boolean; message?: string; error?: string } | undefined;
  return (
    <s-page heading="Models" inlineSize="large">
      <s-button slot="primary-action" href="/app" variant="primary">
        Open Studio
      </s-button>
      <div className="c3d-resource-page c3d-layout-wide">
        <header className="c3d-resource-head">
          <div>
            <div className="c3d-resource-eyebrow">3D assets</div>
            <h2>Model library</h2>
            <p>
              Source models and persisted analysis assets linked to configurator
              products.
            </p>
          </div>
          <div className="c3d-resource-head-actions">
            <span className="c3d-resource-pill is-info">
              {data.assets.length} assets
            </span>
            <span className="c3d-resource-pill">
              {data.originalCount} originals
            </span>
          </div>
        </header>
        {actionData && (
          <s-banner tone={actionData.ok ? "success" : "critical"}>
            <s-paragraph>{actionData.message ?? actionData.error}</s-paragraph>
          </s-banner>
        )}
        <div className="c3d-resource-kpis">
          <div className="c3d-resource-kpi">
            <HelpLabel help="Persisted model asset records associated with Configure3D products, including preserved originals and future optimized derivatives.">
              Model assets
            </HelpLabel>
            <strong>{data.assets.length}</strong>
            <small>Persisted model records</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Original merchant uploads are preserved so optimization never destroys or replaces the source model.">
              Original sources
            </HelpLabel>
            <strong>{data.originalCount}</strong>
            <small>Preserved upload sources</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Known source bytes across the current model library. This is storage visibility, not storefront transfer per page.">
              Total stored size
            </HelpLabel>
            <strong>{fileSize(data.totalBytes)}</strong>
            <small>Known source payloads</small>
          </div>
          <div className="c3d-resource-kpi">
            <HelpLabel help="Assets whose Shopify/model processing status is ready for use by Configure3D.">
              Ready
            </HelpLabel>
            <strong>
              {data.assets.filter((asset) => asset.status === "READY").length}
            </strong>
            <small>Assets available to runtime</small>
          </div>
        </div>
        <section className="c3d-resource-card">
          <div className="c3d-resource-card-head">
            <div>
              <div className="c3d-resource-eyebrow">Assets</div>
              <h3>All models</h3>
              <p>
                Open the linked product workspace to inspect model health and
                suggestions.
              </p>
            </div>
          </div>
          {data.assets.length ? (
            <div className="c3d-resource-list">
              {data.assets.map((asset) => {
                const report =
                  asset.optimizationReport &&
                  typeof asset.optimizationReport === "object"
                    ? (asset.optimizationReport as Record<string, unknown>)
                    : null;
                return (
                  <div
                    className="c3d-resource-row c3d-model-row"
                    key={asset.id}
                  >
                    <Link
                      className="c3d-resource-row-main c3d-resource-link-main"
                      to={`/app/products/${asset.configuratorProduct.id}?section=3d`}
                      prefetch="intent"
                    >
                      <strong>{asset.originalFilename}</strong>
                      <small>
                        {asset.configuratorProduct.title}
                        {report?.decision === "source-retained"
                          ? " · source already efficient"
                          : typeof report?.reductionPercent === "number"
                            ? ` · ${report.reductionPercent}% reduction`
                            : ""}
                      </small>
                    </Link>
                    <span className="c3d-resource-cell">
                      <small>Status</small>
                      <span>{asset.status}</span>
                    </span>
                    <span className="c3d-resource-cell">
                      <small>Size</small>
                      <span>{fileSize(asset.sizeBytes)}</span>
                    </span>
                    <span className="c3d-resource-cell">
                      <small>Source</small>
                      <span>
                        {asset.isOriginal ? "Original" : "Optimized derivative"}
                      </span>
                    </span>
                    <span className="c3d-model-actions">
                      {asset.isOriginal ? (
                        <Form method="post">
                          <input type="hidden" name="intent" value="optimize" />
                          <input
                            type="hidden"
                            name="assetId"
                            value={asset.id}
                          />
                          <s-button type="submit" variant="tertiary">
                            Optimize
                          </s-button>
                        </Form>
                      ) : asset.status !== "READY" ? (
                        <Form method="post">
                          <input
                            type="hidden"
                            name="intent"
                            value="refresh-file"
                          />
                          <input
                            type="hidden"
                            name="assetId"
                            value={asset.id}
                          />
                          <s-button type="submit" variant="tertiary">
                            Refresh status
                          </s-button>
                        </Form>
                      ) : (
                        <span className="c3d-model-ready-actions">
                          <span className="c3d-resource-pill is-success">
                            Runtime ready
                          </span>
                          <Form method="post">
                            <input
                              type="hidden"
                              name="intent"
                              value="use-runtime"
                            />
                            <input
                              type="hidden"
                              name="assetId"
                              value={asset.id}
                            />
                            <s-button type="submit" variant="primary">
                              Use for runtime
                            </s-button>
                          </Form>
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="c3d-resource-empty">
              <strong>No model assets yet</strong>
              <span>
                Upload a GLB from Studio to create the first model asset and
                health report.
              </span>
              <s-button href="/app" variant="primary">
                Open Studio
              </s-button>
            </div>
          )}
        </section>
        <NextStepCard
          title="Generate runtime derivatives without touching originals"
          description="Optimize creates a reviewed Shopify-hosted GLB derivative with Meshopt geometry compression, texture resizing, and an auditable before/after report."
          href="/app/performance"
          action="Review model budgets"
          secondaryHref="/app/health"
          secondaryAction="Check model health"
        />
      </div>
    </s-page>
  );
}
