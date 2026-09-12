import type { ActionFunctionArgs } from "react-router";
import { legacyConfigToGraph } from "../domain/product-graph";
import {
  parseModelReport,
  syncStudioModelAnalysis,
} from "../domain/product-graph/sync-model-analysis.server";
import { authenticate } from "../shopify.server";
import { requireTeamPermission } from "../saas/team.server";
import { invalidateAdminRouteData } from "../lib/admin-route-cache.server";
import {
  checkConfiguratorProductLimit,
  getBillingState,
} from "../saas/merchant.server";
import {
  getOrLoadServerCache,
  invalidateServerCache,
} from "../lib/server-cache";

function text(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

function jsonError(message: string, status = 400, details?: unknown) {
  return Response.json({ ok: false, error: message, details }, { status });
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session, billing } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = text(form, "intent");
  await requireTeamPermission(
    session,
    intent === "product-detail" || intent === "file-status" ? "view" : "design",
  );

  if (intent === "product-detail") {
    const productId = text(form, "productId");
    if (!productId) return jsonError("Missing product ID.");
    const startedAt = performance.now();

    const cached = await getOrLoadServerCache(
      `shopify:product-detail:${session.shop}:${productId}`,
      async () => {
        const response = await admin.graphql(
          `#graphql
            query Configure3DProductDetail($id: ID!) {
              node(id: $id) {
                ... on Product {
                  id
                  variants(first: 1) { nodes { id price } }
                  configure3dConfig: metafield(namespace: "configure3d", key: "config") {
                    jsonValue
                  }
                  configure3dModel: metafield(namespace: "configure3d", key: "model") {
                    reference {
                      ... on GenericFile {
                        id
                        fileStatus
                        alt
                        url
                        mimeType
                        originalFileSize
                      }
                    }
                  }
                  configure3dModelUrl: metafield(namespace: "configure3d", key: "model_url") {
                    value
                  }
                }
              }
            }
          `,
          { variables: { id: productId } },
        );
        const payload = await response.json();
        const product = payload.data?.node;
        if (!product?.id) throw new Error("Shopify product not found.");
        return {
          id: product.id,
          variantId: product.variants?.nodes?.[0]?.id ?? null,
          variantPrice: Number(product.variants?.nodes?.[0]?.price ?? 0),
          config: product.configure3dConfig?.jsonValue ?? null,
          model: product.configure3dModel?.reference ?? null,
          modelUrl: product.configure3dModelUrl?.value ?? null,
        };
      },
      20_000,
    );

    return Response.json(
      { ok: true, product: cached.value, cache: cached.status },
      {
        headers: {
          "Server-Timing": `shopify-detail;dur=${(performance.now() - startedAt).toFixed(1)};desc="${cached.status}"`,
          "X-Configure3D-Cache": cached.status,
        },
      },
    );
  }

  if (intent === "ensure-pricing") {
    const lookup = await admin.graphql(
      `#graphql
        query Configure3DPricingState {
          products(first: 1, query: "handle:configure3d-pricing-component") {
            nodes {
              id
              title
              handle
              variants(first: 1) { nodes { id price } }
            }
          }
          cartTransforms(first: 10) {
            nodes {
              id
              blockOnFailure
              metafield(namespace: "$app", key: "function-configuration") { jsonValue }
            }
          }
        }
      `,
    );
    const lookupPayload = await lookup.json();
    let product = lookupPayload.data?.products?.nodes?.[0] ?? null;

    if (!product) {
      const created = await admin.graphql(
        `#graphql
          mutation Configure3DCreatePricingProduct($product: ProductCreateInput!) {
            productCreate(product: $product) {
              product {
                id
                title
                handle
                variants(first: 1) { nodes { id price } }
              }
              userErrors { field message }
            }
          }
        `,
        {
          variables: {
            product: {
              title: "Configure3D Pricing Component",
              handle: "configure3d-pricing-component",
              status: "ACTIVE",
              vendor: "Configure3D",
              productType: "Configure3D Internal",
            },
          },
        },
      );
      const createdPayload = await created.json();
      const createdResult = createdPayload.data?.productCreate;
      if (createdResult?.userErrors?.length) {
        return jsonError(
          "Could not create the Configure3D pricing component.",
          400,
          createdResult.userErrors,
        );
      }
      product = createdResult?.product ?? null;
    }

    const feeVariantId = product?.variants?.nodes?.[0]?.id;
    if (!product?.id || !feeVariantId) {
      return jsonError(
        "Configure3D pricing component has no usable variant.",
        502,
      );
    }

    if (Number(product.variants.nodes[0]?.price ?? 0) !== 0) {
      const resetPrice = await admin.graphql(
        `#graphql
          mutation Configure3DResetPricingVariant($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
            productVariantsBulkUpdate(productId: $productId, variants: $variants) {
              productVariants { id price }
              userErrors { field message }
            }
          }
        `,
        {
          variables: {
            productId: product.id,
            variants: [{ id: feeVariantId, price: "0.00" }],
          },
        },
      );
      const resetPayload = await resetPrice.json();
      if (resetPayload.data?.productVariantsBulkUpdate?.userErrors?.length) {
        return jsonError(
          "Could not initialize Configure3D pricing.",
          400,
          resetPayload.data.productVariantsBulkUpdate.userErrors,
        );
      }
    }

    let transform = lookupPayload.data?.cartTransforms?.nodes?.[0] ?? null;
    const configuration = JSON.stringify({ feeVariantId });
    if (!transform) {
      const createdTransform = await admin.graphql(
        `#graphql
          mutation Configure3DCreateCartTransform($functionHandle: String!, $metafields: [MetafieldInput!]) {
            cartTransformCreate(
              functionHandle: $functionHandle,
              blockOnFailure: false,
              metafields: $metafields
            ) {
              cartTransform { id blockOnFailure }
              userErrors { field message }
            }
          }
        `,
        {
          variables: {
            functionHandle: "configure3d-pricing",
            metafields: [
              {
                namespace: "$app",
                key: "function-configuration",
                type: "json",
                value: configuration,
              },
            ],
          },
        },
      );
      const createdPayload = await createdTransform.json();
      const createdResult = createdPayload.data?.cartTransformCreate;
      if (createdResult?.userErrors?.length) {
        return jsonError(
          "Could not enable Configure3D cart pricing.",
          400,
          createdResult.userErrors,
        );
      }
      transform = createdResult?.cartTransform ?? null;
    } else {
      const saved = await admin.graphql(
        `#graphql
          mutation Configure3DUpdateCartTransformConfig($metafields: [MetafieldsSetInput!]!) {
            metafieldsSet(metafields: $metafields) {
              metafields { id key namespace value }
              userErrors { field message code }
            }
          }
        `,
        {
          variables: {
            metafields: [
              {
                ownerId: transform.id,
                namespace: "$app",
                key: "function-configuration",
                type: "json",
                value: configuration,
              },
            ],
          },
        },
      );
      const savedPayload = await saved.json();
      if (savedPayload.data?.metafieldsSet?.userErrors?.length) {
        return jsonError(
          "Could not update Configure3D cart pricing.",
          400,
          savedPayload.data.metafieldsSet.userErrors,
        );
      }
    }

    return Response.json({
      ok: true,
      pricingReady: Boolean(transform?.id),
      feeProductId: product.id,
      feeVariantId,
      cartTransformId: transform?.id ?? null,
    });
  }

  if (intent === "prepare-upload") {
    const filename = text(form, "filename");
    const fileSize = text(form, "fileSize");
    if (!filename.toLowerCase().endsWith(".glb")) {
      return jsonError("Configure3D currently accepts .glb models only.");
    }
    if (!/^\d+$/.test(fileSize) || Number(fileSize) <= 0) {
      return jsonError("Invalid GLB file size.");
    }

    const response = await admin.graphql(
      `#graphql
        mutation Configure3DStagedUpload($input: [StagedUploadInput!]!) {
          stagedUploadsCreate(input: $input) {
            stagedTargets {
              url
              resourceUrl
              parameters { name value }
            }
            userErrors { field message }
          }
        }
      `,
      {
        variables: {
          input: [
            {
              filename,
              mimeType: "model/gltf-binary",
              fileSize,
              resource: "FILE",
              httpMethod: "POST",
            },
          ],
        },
      },
    );
    const payload = await response.json();
    const result = payload.data?.stagedUploadsCreate;
    if (result?.userErrors?.length) {
      return jsonError(
        "Shopify could not prepare the GLB upload.",
        400,
        result.userErrors,
      );
    }
    const target = result?.stagedTargets?.[0];
    if (!target)
      return jsonError("Shopify returned no staged upload target.", 502);
    return Response.json({ ok: true, target });
  }

  if (intent === "finalize-upload") {
    const filename = text(form, "filename");
    const resourceUrl = text(form, "resourceUrl");
    if (!filename || !resourceUrl) return jsonError("Missing upload data.");

    const response = await admin.graphql(
      `#graphql
        mutation Configure3DCreateFile($files: [FileCreateInput!]!) {
          fileCreate(files: $files) {
            files {
              id
              fileStatus
              alt
              ... on GenericFile {
                alt
                url
                mimeType
                originalFileSize
                fileErrors { code message }
              }
            }
            userErrors { field message code }
          }
        }
      `,
      {
        variables: {
          files: [
            {
              contentType: "FILE",
              originalSource: resourceUrl,
              filename,
              alt: `Configure3D GLB: ${filename}`,
            },
          ],
        },
      },
    );
    const payload = await response.json();
    const result = payload.data?.fileCreate;
    if (result?.userErrors?.length) {
      return jsonError(
        "Shopify could not register the GLB file.",
        400,
        result.userErrors,
      );
    }
    const file = result?.files?.[0];
    if (!file) return jsonError("Shopify returned no GLB file.", 502);
    return Response.json({ ok: true, file });
  }

  if (intent === "file-status") {
    const fileId = text(form, "fileId");
    if (!fileId) return jsonError("Missing file ID.");
    const response = await admin.graphql(
      `#graphql
        query Configure3DFileStatus($id: ID!) {
          node(id: $id) {
            ... on GenericFile {
              id
              fileStatus
              alt
              url
              mimeType
              originalFileSize
              fileErrors { code message }
            }
          }
        }
      `,
      { variables: { id: fileId } },
    );
    const payload = await response.json();
    return Response.json({ ok: true, file: payload.data?.node ?? null });
  }

  if (intent === "save-config") {
    const productId = text(form, "productId");
    const productHandle = text(form, "productHandle") || null;
    const configValue = text(form, "config");
    const modelId = text(form, "modelId");
    const modelUrl = text(form, "modelUrl");
    if (!productId || !configValue || !modelUrl) {
      return jsonError("Product, GLB URL and configuration are required.");
    }

    const access = await getBillingState({ billing, shop: session.shop });
    if (!access.active || !access.planKey) {
      return jsonError(
        "Choose a Configure3D plan and approve the Shopify subscription before publishing.",
        402,
      );
    }
    const limit = await checkConfiguratorProductLimit({
      shop: session.shop,
      planKey: access.planKey,
      shopifyProductId: productId,
    });
    if (!limit.allowed)
      return jsonError(limit.message ?? "Plan limit reached.", 402);

    let legacyConfig: Parameters<typeof legacyConfigToGraph>[0]["config"];
    try {
      legacyConfig = JSON.parse(configValue) as Parameters<
        typeof legacyConfigToGraph
      >[0]["config"];
    } catch {
      return jsonError("Configuration JSON is invalid.");
    }

    let modelReport: ReturnType<typeof parseModelReport> = null;
    const modelReportValue = text(form, "modelReport");
    try {
      modelReport = parseModelReport(modelReportValue);
    } catch (error) {
      return jsonError(
        "Model analysis report is invalid.",
        400,
        error instanceof Error ? error.message : undefined,
      );
    }

    const metafields: Array<Record<string, string>> = [
      {
        ownerId: productId,
        namespace: "configure3d",
        key: "config",
        type: "json",
        value: configValue,
      },
      {
        ownerId: productId,
        namespace: "configure3d",
        key: "model_url",
        type: "single_line_text_field",
        value: modelUrl,
      },
    ];
    if (modelId) {
      metafields.push({
        ownerId: productId,
        namespace: "configure3d",
        key: "model",
        type: "file_reference",
        value: modelId,
      });
    }

    const response = await admin.graphql(
      `#graphql
        mutation Configure3DSave($metafields: [MetafieldsSetInput!]!) {
          metafieldsSet(metafields: $metafields) {
            metafields { id namespace key type value }
            userErrors { field message code }
          }
        }
      `,
      { variables: { metafields } },
    );
    const payload = await response.json();
    const result = payload.data?.metafieldsSet;
    if (result?.userErrors?.length) {
      return jsonError(
        "Shopify could not save this configuration.",
        400,
        result.userErrors,
      );
    }
    const configured = await syncStudioModelAnalysis({
      shop: session.shop,
      productId,
      productTitle: legacyConfig?.productName ?? "Shopify product",
      productHandle,
      currency: legacyConfig?.currency ?? "USD",
      modelId: modelId || null,
      modelUrl,
      modelFilename: legacyConfig?.modelFilename ?? null,
      legacyConfig,
      modelReport,
    });
    invalidateServerCache(`shopify:studio-products:${session.shop}`);
    invalidateServerCache(`shopify:settings:${session.shop}`);
    invalidateServerCache(
      `shopify:product-detail:${session.shop}:${productId}`,
    );
    invalidateAdminRouteData(session.shop);
    return Response.json({
      ok: true,
      metafields: result?.metafields ?? [],
      configuratorProductId: configured.id,
      modelReportPersisted: Boolean(modelReport),
    });
  }

  return jsonError("Unknown Configure3D action.");
};
