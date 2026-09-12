import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";

export const DEVELOPER_API_SCOPES = [
  "products:read",
  "production:read",
  "quotes:read",
] as const;
export type DeveloperApiScope = (typeof DEVELOPER_API_SCOPES)[number];

export const DEVELOPER_WEBHOOK_EVENTS = [
  "product.draft.saved",
  "product.published",
  "quote.created",
  "production.generated",
  "template.applied",
] as const;
export type DeveloperWebhookEvent = (typeof DEVELOPER_WEBHOOK_EVENTS)[number];

const API_RATE_LIMIT_PER_MINUTE = 300;
const MAX_API_KEYS_PER_SHOP = 20;
const MAX_WEBHOOK_ENDPOINTS_PER_SHOP = 20;
const WEBHOOK_FAILURE_PAUSE_THRESHOLD = 5;
const WEBHOOK_TIMEOUT_MS = 2_000;

function platformSecret() {
  const value = process.env.SHOPIFY_API_SECRET ?? "";
  if (!value) throw new Error("Platform encryption secret is unavailable.");
  return value;
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function encryptionKey() {
  return createHash("sha256")
    .update(`${platformSecret()}:configure3d:developer-webhooks:v1`)
    .digest();
}

export function encryptDeveloperSecret(secret: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptDeveloperSecret(value: string) {
  const [version, ivRaw, tagRaw, encryptedRaw] = value.split(".");
  if (version !== "v1" || !ivRaw || !tagRaw || !encryptedRaw) {
    throw new Error("Stored webhook secret is invalid.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(ivRaw, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagRaw, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedRaw, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function safeCompareHex(leftHex: string, rightHex: string) {
  if (leftHex.length !== rightHex.length) return false;
  const left = Buffer.from(leftHex, "hex");
  const right = Buffer.from(rightHex, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function createDeveloperApiKey(input: {
  shop: string;
  name: string;
  scopes: DeveloperApiScope[];
}) {
  const name = input.name.trim().slice(0, 80) || "API key";
  const scopes = [...new Set(input.scopes)].filter((scope) =>
    DEVELOPER_API_SCOPES.includes(scope),
  );
  if (!scopes.length) throw new Error("Choose at least one API scope.");
  const keyCount = await prisma.developerApiKey.count({
    where: { shop: input.shop, revokedAt: null },
  });
  if (keyCount >= MAX_API_KEYS_PER_SHOP) {
    throw new Error(
      `A shop can have up to ${MAX_API_KEYS_PER_SHOP} active API keys.`,
    );
  }

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const prefix = randomBytes(5).toString("hex");
    const secret = randomBytes(24).toString("base64url");
    const token = `c3d_live_${prefix}_${secret}`;
    try {
      const record = await prisma.developerApiKey.create({
        data: {
          shop: input.shop,
          name,
          keyPrefix: prefix,
          secretHash: digest(token),
          scopes,
        },
        select: {
          id: true,
          name: true,
          keyPrefix: true,
          scopes: true,
          createdAt: true,
        },
      });
      return { record, token };
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code !== "P2002" || attempt === 3) throw error;
    }
  }
  throw new Error("Could not generate a unique API key.");
}

function parseApiToken(token: string) {
  const match = /^c3d_live_([a-f0-9]{10})_([A-Za-z0-9_-]{20,})$/.exec(token);
  return match ? { prefix: match[1] } : null;
}

export async function authenticateDeveloperRequest(
  request: Request,
  requiredScope: DeveloperApiScope,
) {
  const header = request.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const parsed = parseApiToken(token);
  if (!parsed) {
    throw Response.json(
      { error: "invalid_api_key", message: "Use a valid Bearer API key." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  const key = await prisma.developerApiKey.findUnique({
    where: { keyPrefix: parsed.prefix },
  });
  if (!key || key.revokedAt || !safeCompareHex(key.secretHash, digest(token))) {
    throw Response.json(
      { error: "invalid_api_key", message: "API key is invalid or revoked." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  if (!key.scopes.includes(requiredScope)) {
    throw Response.json(
      {
        error: "insufficient_scope",
        message: `This endpoint requires ${requiredScope}.`,
      },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  const since = new Date(Date.now() - 60_000);
  const recent = await prisma.runtimeEvent.count({
    where: {
      shop: key.shop,
      eventType: "developer_api_request",
      createdAt: { gte: since },
      metadata: { path: ["keyPrefix"], equals: key.keyPrefix },
    },
  });
  if (recent >= API_RATE_LIMIT_PER_MINUTE) {
    throw Response.json(
      {
        error: "rate_limited",
        message: "Developer API rate limit exceeded. Try again shortly.",
      },
      {
        status: 429,
        headers: { "Cache-Control": "no-store", "Retry-After": "60" },
      },
    );
  }
  const now = new Date();
  const shouldRefreshLastUsed =
    !key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > 5 * 60_000;
  await Promise.all([
    ...(shouldRefreshLastUsed
      ? [
          prisma.developerApiKey.update({
            where: { id: key.id },
            data: { lastUsedAt: now },
          }),
        ]
      : []),
    prisma.runtimeEvent.create({
      data: {
        shop: key.shop,
        eventType: "developer_api_request",
        metadata: {
          keyPrefix: key.keyPrefix,
          scope: requiredScope,
          path: new URL(request.url).pathname,
        },
      },
    }),
  ]);
  return { shop: key.shop, keyId: key.id, keyPrefix: key.keyPrefix };
}

function isPrivateIpv4(address: string) {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part)))
    return true;
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 192 && b === 0 && parts[2] === 2) ||
    (a === 198 && b === 51 && parts[2] === 100) ||
    (a === 203 && b === 0 && parts[2] === 113) ||
    a >= 224
  );
}

function isPrivateIpv6(address: string) {
  const normalized = address.toLowerCase();
  if (normalized === "::" || normalized === "::1") return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  if (/^fe[89ab]/.test(normalized)) return true;
  if (normalized.startsWith("ff")) return true;
  if (normalized.startsWith("2001:db8")) return true;
  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice("::ffff:".length);
    return isIP(mapped) === 4 ? isPrivateIpv4(mapped) : true;
  }
  return false;
}

function isPrivateAddress(address: string) {
  const family = isIP(address);
  return family === 4
    ? isPrivateIpv4(address)
    : family === 6
      ? isPrivateIpv6(address)
      : true;
}

type ResolvedWebhookTarget = {
  url: string;
  hostname: string;
  addresses: Array<{ address: string; family: 4 | 6 }>;
};

export async function resolveDeveloperWebhookTarget(
  rawUrl: string,
): Promise<ResolvedWebhookTarget> {
  if (rawUrl.length > 2048) throw new Error("Webhook URL is too long.");
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("Webhook URL is invalid.");
  }
  if (url.protocol !== "https:") {
    throw new Error("Webhook endpoints must use HTTPS.");
  }
  if (url.username || url.password) {
    throw new Error("Webhook URLs cannot include credentials.");
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error("Webhook endpoint must be a public internet host.");
  }

  let addresses: Array<{ address: string; family: 4 | 6 }>;
  if (isIP(hostname)) {
    if (isPrivateAddress(hostname)) {
      throw new Error("Webhook endpoint cannot use a private or reserved IP.");
    }
    addresses = [{ address: hostname, family: isIP(hostname) as 4 | 6 }];
  } else {
    try {
      addresses = (await lookup(hostname, { all: true, verbatim: true })).map(
        (item) => ({
          address: item.address,
          family: item.family as 4 | 6,
        }),
      );
    } catch {
      throw new Error("Webhook hostname could not be resolved.");
    }
    if (
      !addresses.length ||
      addresses.some((item) => isPrivateAddress(item.address))
    ) {
      throw new Error(
        "Webhook hostname resolves to a private or reserved address.",
      );
    }
  }
  url.hash = "";
  return { url: url.toString(), hostname, addresses };
}

export async function validateDeveloperWebhookUrl(rawUrl: string) {
  return (await resolveDeveloperWebhookTarget(rawUrl)).url;
}

function postPinnedWebhook(input: {
  target: ResolvedWebhookTarget;
  body: string;
  headers: Record<string, string>;
}) {
  const url = new URL(input.target.url);
  const targetAddress = input.target.addresses[0];
  if (!targetAddress)
    throw new Error("Webhook endpoint has no public address.");
  return new Promise<number>((resolve, reject) => {
    const request = httpsRequest(
      {
        protocol: "https:",
        hostname: input.target.hostname,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: "POST",
        headers: {
          ...input.headers,
          Host: url.host,
          "Content-Length": Buffer.byteLength(input.body).toString(),
        },
        servername: input.target.hostname,
        lookup: (_hostname, _options, callback) => {
          callback(null, targetAddress.address, targetAddress.family);
        },
      },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      },
    );
    request.setTimeout(WEBHOOK_TIMEOUT_MS, () => {
      request.destroy(new Error("Webhook delivery timed out."));
    });
    request.on("error", reject);
    request.end(input.body);
  });
}

export async function createDeveloperWebhook(input: {
  shop: string;
  name: string;
  url: string;
  events: DeveloperWebhookEvent[];
}) {
  const events = [...new Set(input.events)].filter((event) =>
    DEVELOPER_WEBHOOK_EVENTS.includes(event),
  );
  if (!events.length) throw new Error("Choose at least one webhook event.");
  const endpointCount = await prisma.developerWebhookEndpoint.count({
    where: { shop: input.shop },
  });
  if (endpointCount >= MAX_WEBHOOK_ENDPOINTS_PER_SHOP) {
    throw new Error(
      `A shop can have up to ${MAX_WEBHOOK_ENDPOINTS_PER_SHOP} webhook endpoints.`,
    );
  }
  const target = await resolveDeveloperWebhookTarget(input.url);
  const url = target.url;
  const secret = `whsec_${randomBytes(24).toString("base64url")}`;
  const endpoint = await prisma.developerWebhookEndpoint.create({
    data: {
      shop: input.shop,
      name: input.name.trim().slice(0, 80) || "Webhook",
      url,
      secretEncrypted: encryptDeveloperSecret(secret),
      events,
    },
  });
  return { endpoint, secret };
}

async function deliverDeveloperWebhook(input: {
  endpoint: {
    id: string;
    shop: string;
    url: string;
    secretEncrypted: string;
    failureCount: number;
  };
  eventType: DeveloperWebhookEvent | "webhook.test";
  payload: Prisma.InputJsonValue;
}) {
  const deliveryId = `evt_${randomBytes(12).toString("hex")}`;
  const envelope = {
    id: deliveryId,
    event: input.eventType,
    createdAt: new Date().toISOString(),
    data: input.payload,
  };
  const rawBody = JSON.stringify(envelope);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const secret = decryptDeveloperSecret(input.endpoint.secretEncrypted);
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  const delivery = await prisma.developerWebhookDelivery.create({
    data: {
      endpointId: input.endpoint.id,
      eventType: input.eventType,
      payload: envelope as unknown as Prisma.InputJsonValue,
      status: "SENDING",
      attempts: 1,
    },
  });

  try {
    const target = await resolveDeveloperWebhookTarget(input.endpoint.url);
    const statusCode = await postPinnedWebhook({
      target,
      body: rawBody,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Configure3D-Webhooks/1.0",
        "X-Configure3D-Delivery": deliveryId,
        "X-Configure3D-Event": input.eventType,
        "X-Configure3D-Timestamp": timestamp,
        "X-Configure3D-Signature": `sha256=${signature}`,
      },
    });
    const delivered = statusCode >= 200 && statusCode < 300;
    const nextFailureCount = delivered ? 0 : input.endpoint.failureCount + 1;
    const autoPause = nextFailureCount >= WEBHOOK_FAILURE_PAUSE_THRESHOLD;
    await Promise.all([
      prisma.developerWebhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: delivered ? "DELIVERED" : "FAILED",
          responseStatus: statusCode,
          deliveredAt: delivered ? new Date() : null,
          error: delivered ? null : `HTTP ${statusCode || "unknown"}`,
        },
      }),
      prisma.developerWebhookEndpoint.update({
        where: { id: input.endpoint.id },
        data: {
          lastDeliveryAt: new Date(),
          lastStatus: statusCode || null,
          failureCount: delivered ? 0 : { increment: 1 },
          ...(autoPause ? { active: false } : {}),
        },
      }),
    ]);
  } catch (error) {
    const message =
      error instanceof Error ? error.message.slice(0, 500) : "Delivery failed";
    const nextFailureCount = input.endpoint.failureCount + 1;
    const autoPause = nextFailureCount >= WEBHOOK_FAILURE_PAUSE_THRESHOLD;
    await Promise.all([
      prisma.developerWebhookDelivery.update({
        where: { id: delivery.id },
        data: { status: "FAILED", error: message },
      }),
      prisma.developerWebhookEndpoint.update({
        where: { id: input.endpoint.id },
        data: {
          lastDeliveryAt: new Date(),
          lastStatus: null,
          failureCount: { increment: 1 },
          ...(autoPause ? { active: false } : {}),
        },
      }),
    ]);
  }
}

export async function dispatchDeveloperWebhook(input: {
  shop: string;
  eventType: DeveloperWebhookEvent;
  payload: Prisma.InputJsonValue;
}) {
  const endpoints = await prisma.developerWebhookEndpoint.findMany({
    where: {
      shop: input.shop,
      active: true,
      events: { has: input.eventType },
    },
    select: {
      id: true,
      shop: true,
      url: true,
      secretEncrypted: true,
      failureCount: true,
    },
    take: 20,
  });
  if (!endpoints.length) return { attempted: 0 };
  await Promise.allSettled(
    endpoints.map((endpoint) =>
      deliverDeveloperWebhook({
        endpoint,
        eventType: input.eventType,
        payload: input.payload,
      }),
    ),
  );
  return { attempted: endpoints.length };
}

export async function testDeveloperWebhookEndpoint(input: {
  shop: string;
  endpointId: string;
}) {
  const endpoint = await prisma.developerWebhookEndpoint.findFirst({
    where: { id: input.endpointId, shop: input.shop },
    select: {
      id: true,
      shop: true,
      url: true,
      secretEncrypted: true,
      failureCount: true,
    },
  });
  if (!endpoint) throw new Error("Webhook endpoint not found.");
  await deliverDeveloperWebhook({
    endpoint,
    eventType: "webhook.test",
    payload: {
      shop: input.shop,
      message: "Configure3D webhook test",
    },
  });
  return prisma.developerWebhookEndpoint.findUniqueOrThrow({
    where: { id: endpoint.id },
    select: {
      active: true,
      lastStatus: true,
      failureCount: true,
      lastDeliveryAt: true,
    },
  });
}

export function developerApiHeaders() {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
    "X-Configure3D-API-Version": "2026-09-12",
  };
}
