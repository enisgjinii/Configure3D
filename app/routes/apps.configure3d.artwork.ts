import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";
import { productGraphSchema, type ProductGraph } from "../domain/product-graph";
import { finalizeStagedImageToShopify } from "../saas/shopify-file.server";
import { authenticate } from "../shopify.server";

const SUPPORTED_MIME = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_FILE_SIZE = 8 * 1024 * 1024;
const TOKEN_TTL_MS = 15 * 60_000;

type UploadTokenPayload = {
  v: 1;
  exp: number;
  shop: string;
  productId: string;
  layerId: string;
  resourceUrl: string;
  filename: string;
  mimeType: string;
  size: number;
};

function secret() {
  const value = process.env.SHOPIFY_API_SECRET ?? "";
  if (!value) throw new Error("Shopify secret is unavailable.");
  return value;
}

function signPayload(payload: UploadTokenPayload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

function verifyPayload(token: string): UploadTokenPayload {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) throw new Error("Invalid upload token.");
  const expected = createHmac("sha256", secret())
    .update(encoded)
    .digest("base64url");
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new Error("Invalid upload token.");
  }
  const parsed = JSON.parse(
    Buffer.from(encoded, "base64url").toString("utf8"),
  ) as UploadTokenPayload;
  if (parsed.v !== 1 || parsed.exp < Date.now()) {
    throw new Error("Upload token expired.");
  }
  return parsed;
}

function safeExtension(mimeType: string) {
  if (mimeType === "image/png") return "png";
  if (mimeType === "image/webp") return "webp";
  return "jpg";
}

async function requireUploadLayer(input: {
  shop: string;
  productId: string;
  layerId: string;
}) {
  const product = await prisma.configuratorProduct.findUnique({
    where: {
      shop_shopifyProductId: {
        shop: input.shop,
        shopifyProductId: input.productId,
      },
    },
    select: {
      id: true,
      title: true,
      activeVersion: { select: { graph: true } },
    },
  });
  if (!product?.activeVersion) throw new Error("Published product not found.");
  const graph = productGraphSchema.parse(
    product.activeVersion.graph,
  ) as ProductGraph;
  const layer = (graph.personalization?.zones ?? [])
    .flatMap((zone) => zone.layers)
    .find((item) => item.id === input.layerId);
  if (!layer || layer.type !== "customer_image") {
    throw new Error("Customer artwork upload is not enabled here.");
  }
  return { product, layer };
}

async function enforceRateLimit(shop: string, productId: string) {
  const [productHour, shopDay] = await Promise.all([
    prisma.runtimeEvent.count({
      where: {
        shop,
        shopifyProductId: productId,
        eventType: "customer_artwork_prepare",
        createdAt: { gte: new Date(Date.now() - 60 * 60_000) },
      },
    }),
    prisma.runtimeEvent.count({
      where: {
        shop,
        eventType: "customer_artwork_prepare",
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60_000) },
      },
    }),
  ]);
  if (productHour >= 20 || shopDay >= 100) {
    throw new Error("Artwork upload limit reached. Try again later.");
  }
}

async function prepareUpload(
  admin: NonNullable<
    Awaited<ReturnType<typeof authenticate.public.appProxy>>["admin"]
  >,
  shop: string,
  body: Record<string, unknown>,
) {
  const productId = String(body.productId ?? "").trim();
  const layerId = String(body.layerId ?? "").trim();
  const mimeType = String(body.mimeType ?? "")
    .trim()
    .toLowerCase();
  const size = Number(body.size ?? 0);
  if (!productId.startsWith("gid://shopify/Product/")) {
    throw new Error("Invalid product.");
  }
  if (!layerId || layerId.length > 160) throw new Error("Invalid upload slot.");
  if (!SUPPORTED_MIME.has(mimeType)) {
    throw new Error("Artwork must be PNG, JPG, or WebP.");
  }
  if (!Number.isFinite(size) || size <= 0 || size > MAX_FILE_SIZE) {
    throw new Error("Artwork must be 8 MB or smaller.");
  }
  const { product, layer } = await requireUploadLayer({
    shop,
    productId,
    layerId,
  });
  if (size > layer.maxFileSizeBytes) {
    throw new Error(
      `Artwork exceeds this upload slot’s ${Math.round(layer.maxFileSizeBytes / 1024 / 1024)} MB limit.`,
    );
  }
  await enforceRateLimit(shop, productId);

  const filename = `configure3d-${layerId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(
      0,
      50,
    )}-${randomBytes(6).toString("hex")}.${safeExtension(mimeType)}`;
  const response = await admin.graphql(
    `#graphql
      mutation Configure3DCustomerArtworkTarget($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets { url resourceUrl parameters { name value } }
          userErrors { field message }
        }
      }
    `,
    {
      variables: {
        input: [
          {
            filename,
            mimeType,
            fileSize: String(size),
            resource: "IMAGE",
            httpMethod: "POST",
          },
        ],
      },
    },
  );
  const payload = await response.json();
  const result = payload.data?.stagedUploadsCreate;
  if (result?.userErrors?.length) {
    throw new Error(
      result.userErrors
        .map((error: { message: string }) => error.message)
        .join("; "),
    );
  }
  const target = result?.stagedTargets?.[0];
  if (!target?.url || !target?.resourceUrl) {
    throw new Error("Shopify returned no upload target.");
  }
  const uploadToken = signPayload({
    v: 1,
    exp: Date.now() + TOKEN_TTL_MS,
    shop,
    productId,
    layerId,
    resourceUrl: String(target.resourceUrl),
    filename,
    mimeType,
    size,
  });
  await prisma.runtimeEvent.create({
    data: {
      shop,
      configuratorProductId: product.id,
      shopifyProductId: productId,
      eventType: "customer_artwork_prepare",
      metadata: { mimeType, size },
    },
  });
  return {
    uploadToken,
    target: {
      url: String(target.url),
      parameters: (target.parameters ?? []).map(
        (parameter: { name: string; value: string }) => ({
          name: String(parameter.name),
          value: String(parameter.value),
        }),
      ),
    },
  };
}

async function finalizeUpload(
  admin: NonNullable<
    Awaited<ReturnType<typeof authenticate.public.appProxy>>["admin"]
  >,
  shop: string,
  body: Record<string, unknown>,
) {
  const token = String(body.uploadToken ?? "");
  if (!token || token.length > 8_000) throw new Error("Invalid upload token.");
  const payload = verifyPayload(token);
  if (payload.shop !== shop) throw new Error("Upload token shop mismatch.");
  const { product, layer } = await requireUploadLayer({
    shop,
    productId: payload.productId,
    layerId: payload.layerId,
  });
  if (payload.size > layer.maxFileSizeBytes)
    throw new Error("Artwork is too large.");
  const file = await finalizeStagedImageToShopify({
    admin,
    resourceUrl: payload.resourceUrl,
    filename: payload.filename,
    alt: `Customer artwork for ${product.title}`,
  });
  await prisma.runtimeEvent.create({
    data: {
      shop,
      configuratorProductId: product.id,
      shopifyProductId: payload.productId,
      eventType: "customer_artwork_upload",
      metadata: {
        mimeType: payload.mimeType,
        size: payload.size,
        layerId: payload.layerId,
      },
    },
  });
  return {
    layerId: payload.layerId,
    fileId: file.id,
    url: file.url,
    width: file.width,
    height: file.height,
  };
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.public.appProxy(request);
  return Response.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
};

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const context = await authenticate.public.appProxy(request);
    if (!context.admin || !context.session) {
      return Response.json(
        { ok: false, error: "App is not installed." },
        { status: 401 },
      );
    }
    const raw = await request.text();
    if (!raw || raw.length > 12_000) throw new Error("Invalid upload request.");
    const body = JSON.parse(raw) as Record<string, unknown>;
    const intent = String(body.intent ?? "");
    const result =
      intent === "prepare"
        ? await prepareUpload(context.admin, context.session.shop, body)
        : intent === "finalize"
          ? await finalizeUpload(context.admin, context.session.shop, body)
          : (() => {
              throw new Error("Unsupported upload action.");
            })();
    return Response.json(
      { ok: true, ...result },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Artwork upload failed.";
    return Response.json(
      { ok: false, error: message },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
};
