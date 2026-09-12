import { createHash } from "node:crypto";
import type { LoaderFunctionArgs } from "react-router";
import { buildDecisionLens } from "@configure3d/core/decision-intelligence";
import {
  productGraphSchema,
  runQa,
  type ProductGraph,
} from "@configure3d/core";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";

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

function safeFilename(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "configure3d"
  );
}

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const id = params.id;
  if (!id) throw new Response("Missing product ID", { status: 400 });

  const product = await prisma.configuratorProduct.findFirst({
    where: { id, shop: session.shop },
    select: {
      id: true,
      title: true,
      shopifyProductId: true,
      shopifyHandle: true,
      activeVersionId: true,
      versions: {
        where: { stage: "DRAFT" },
        orderBy: { versionNumber: "desc" },
        take: 1,
        select: {
          id: true,
          versionNumber: true,
          stage: true,
          graph: true,
          updatedAt: true,
        },
      },
      activeVersion: {
        select: {
          id: true,
          versionNumber: true,
          stage: true,
          graph: true,
          updatedAt: true,
        },
      },
    },
  });
  if (!product)
    throw new Response("Configurator product not found", { status: 404 });
  const version = product.versions[0] ?? product.activeVersion;
  if (!version)
    throw new Response("No configuration version exists", { status: 409 });

  const graph = productGraphSchema.parse(version.graph) as ProductGraph;
  const decisionLens = buildDecisionLens(graph);
  const qa = runQa(graph);
  const fingerprintPayload = canonicalize({
    graph,
    baselineState: decisionLens.baselineState,
    version: {
      id: version.id,
      versionNumber: version.versionNumber,
      stage: version.stage,
    },
  });
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(fingerprintPayload))
    .digest("hex");

  const passport = {
    schemaVersion: 1,
    kind: "configure3d-decision-passport",
    generatedAt: new Date().toISOString(),
    fingerprint: `sha256:${fingerprint}`,
    store: session.shop,
    product: {
      id: product.id,
      title: product.title,
      shopifyProductId: product.shopifyProductId,
      shopifyHandle: product.shopifyHandle,
      activeVersionId: product.activeVersionId,
    },
    version: {
      id: version.id,
      number: version.versionNumber,
      stage: version.stage,
      updatedAt: version.updatedAt.toISOString(),
    },
    qa,
    model: graph.model,
    decisionLens,
  };

  return new Response(JSON.stringify(passport, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFilename(product.title)}-decision-passport-v${version.versionNumber}.json"`,
      "Cache-Control": "private, no-store",
      "X-Configure3D-Fingerprint": fingerprint,
    },
  });
};
