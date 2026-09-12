import { Prisma, type PrismaClient } from "@prisma/client";
import { Session as ShopifySession } from "@shopify/shopify-api";
import type { SessionStorage } from "@shopify/shopify-app-session-storage";

type CachedSession = {
  session: ShopifySession;
  expiresAt: number;
};

type SessionStorageDiagnostics = {
  operation: "load" | "store" | "delete" | "deleteMany" | "findByShop" | "none";
  durationMs: number;
  cache: "hit" | "miss" | "none";
  at: number;
};

declare global {
  // eslint-disable-next-line no-var
  var configure3dSessionCache: Map<string, CachedSession> | undefined;
  // eslint-disable-next-line no-var
  var configure3dSessionStorageDiagnostics:
    SessionStorageDiagnostics | undefined;
}

const sessionCache =
  globalThis.configure3dSessionCache ?? new Map<string, CachedSession>();
if (!globalThis.configure3dSessionCache)
  globalThis.configure3dSessionCache = sessionCache;

const CACHE_TTL_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 100;

function record(
  operation: SessionStorageDiagnostics["operation"],
  startedAt: number,
  cache: SessionStorageDiagnostics["cache"] = "none",
) {
  globalThis.configure3dSessionStorageDiagnostics = {
    operation,
    durationMs: performance.now() - startedAt,
    cache,
    at: Date.now(),
  };
}

function pruneCache() {
  const now = Date.now();
  for (const [key, value] of sessionCache) {
    if (value.expiresAt <= now) sessionCache.delete(key);
  }
  while (sessionCache.size > MAX_CACHE_ENTRIES) {
    const first = sessionCache.keys().next().value;
    if (!first) break;
    sessionCache.delete(first);
  }
}

function cacheSession(session: ShopifySession) {
  pruneCache();
  sessionCache.set(session.id, {
    session,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function rowToSession(row: {
  id: string;
  shop: string;
  state: string;
  isOnline: boolean;
  scope: string | null;
  expires: Date | null;
  accessToken: string;
  userId: bigint | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  accountOwner: boolean | null;
  locale: string | null;
  collaborator: boolean | null;
  emailVerified: boolean | null;
  refreshToken: string | null;
  refreshTokenExpires: Date | null;
}) {
  const sessionParams: Record<string, string | number | boolean> = {
    id: row.id,
    shop: row.shop,
    state: row.state,
    isOnline: row.isOnline,
  };
  if (row.userId !== null) sessionParams.userId = row.userId.toString();
  if (row.firstName !== null) sessionParams.firstName = row.firstName;
  if (row.lastName !== null) sessionParams.lastName = row.lastName;
  if (row.email !== null) sessionParams.email = row.email;
  if (row.locale !== null) sessionParams.locale = row.locale;
  if (row.accountOwner !== null) sessionParams.accountOwner = row.accountOwner;
  if (row.collaborator !== null) sessionParams.collaborator = row.collaborator;
  if (row.emailVerified !== null)
    sessionParams.emailVerified = row.emailVerified;
  if (row.expires) sessionParams.expires = row.expires.getTime();
  if (row.scope) sessionParams.scope = row.scope;
  if (row.accessToken) sessionParams.accessToken = row.accessToken;
  if (row.refreshToken) sessionParams.refreshToken = row.refreshToken;
  if (row.refreshTokenExpires) {
    sessionParams.refreshTokenExpires = row.refreshTokenExpires.getTime();
  }
  return ShopifySession.fromPropertyArray(Object.entries(sessionParams), true);
}

function sessionToRow(session: ShopifySession) {
  const params = session.toObject();
  const user = params.onlineAccessInfo?.associated_user;
  return {
    id: session.id,
    shop: session.shop,
    state: session.state,
    isOnline: session.isOnline,
    scope: session.scope || null,
    expires: session.expires || null,
    accessToken: session.accessToken || "",
    userId: user?.id ? BigInt(user.id) : null,
    firstName: user?.first_name || null,
    lastName: user?.last_name || null,
    email: user?.email || null,
    accountOwner: user?.account_owner ?? false,
    locale: user?.locale || null,
    collaborator: user?.collaborator ?? false,
    emailVerified: user?.email_verified ?? false,
    refreshToken: params.refreshToken || null,
    refreshTokenExpires: params.refreshTokenExpires || null,
  };
}

export class FastPrismaSessionStorage implements SessionStorage {
  constructor(private readonly prisma: PrismaClient) {}

  async storeSession(session: ShopifySession): Promise<boolean> {
    const startedAt = performance.now();
    const data = sessionToRow(session);
    try {
      await this.prisma.session.upsert({
        where: { id: session.id },
        update: data,
        create: data,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        await this.prisma.session.upsert({
          where: { id: session.id },
          update: data,
          create: data,
        });
      } else {
        throw error;
      }
    }
    cacheSession(session);
    record("store", startedAt);
    return true;
  }

  async loadSession(id: string): Promise<ShopifySession | undefined> {
    const startedAt = performance.now();
    pruneCache();
    const cached = sessionCache.get(id);
    if (cached && cached.expiresAt > Date.now()) {
      record("load", startedAt, "hit");
      return cached.session;
    }
    const slowTimer = setTimeout(() => {
      console.warn("[session-storage] slow session lookup", {
        kind: id.startsWith("offline_") ? "offline" : "online",
        elapsedMs: Math.round(performance.now() - startedAt),
      });
    }, 1_500);
    let row;
    try {
      row = await this.prisma.session.findUnique({ where: { id } });
    } finally {
      clearTimeout(slowTimer);
    }
    if (!row) {
      record("load", startedAt, "miss");
      return undefined;
    }
    const session = rowToSession(row);
    cacheSession(session);
    record("load", startedAt, "miss");
    return session;
  }

  async deleteSession(id: string): Promise<boolean> {
    const startedAt = performance.now();
    sessionCache.delete(id);
    await this.prisma.session.deleteMany({ where: { id } });
    record("delete", startedAt);
    return true;
  }

  async deleteSessions(ids: string[]): Promise<boolean> {
    const startedAt = performance.now();
    for (const id of ids) sessionCache.delete(id);
    await this.prisma.session.deleteMany({ where: { id: { in: ids } } });
    record("deleteMany", startedAt);
    return true;
  }

  async findSessionsByShop(shop: string): Promise<ShopifySession[]> {
    const startedAt = performance.now();
    const rows = await this.prisma.session.findMany({
      where: { shop },
      take: 25,
      orderBy: [{ expires: "desc" }],
    });
    const sessions = rows.map(rowToSession);
    sessions.forEach(cacheSession);
    record("findByShop", startedAt);
    return sessions;
  }
}

export function getSessionStorageDiagnostics(): SessionStorageDiagnostics {
  return (
    globalThis.configure3dSessionStorageDiagnostics ?? {
      operation: "none",
      durationMs: 0,
      cache: "none",
      at: 0,
    }
  );
}
