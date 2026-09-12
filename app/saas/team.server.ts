import prisma from "../db.server";
import {
  roleHasPermission,
  TEAM_ROLE_COPY,
  TEAM_ROLES,
  type TeamPermission,
  type TeamRole,
} from "./team";

type AdminSessionLike = {
  id: string;
  shop: string;
  onlineAccessInfo?: {
    associated_user?: {
      id?: string | number;
      email?: string;
      first_name?: string;
      last_name?: string;
      account_owner?: boolean;
      collaborator?: boolean;
    };
  };
};

function identityFromSession(session: AdminSessionLike) {
  const user = session.onlineAccessInfo?.associated_user;
  return {
    hasShopifyUser: user?.id !== undefined && user?.id !== null,
    shopifyUserId: String(user?.id ?? session.id),
    email: user?.email?.trim() || null,
    firstName: user?.first_name?.trim() || null,
    lastName: user?.last_name?.trim() || null,
    accountOwner: user?.account_owner === true,
    collaborator: user?.collaborator === true,
  };
}

export async function ensureTeamMember(session: AdminSessionLike) {
  const identity = identityFromSession(session);
  const existing = await prisma.teamMember.findUnique({
    where: {
      shop_shopifyUserId: {
        shop: session.shop,
        shopifyUserId: identity.shopifyUserId,
      },
    },
  });
  const currentCount = existing
    ? null
    : await prisma.teamMember.count({ where: { shop: session.shop } });
  const role: TeamRole = identity.accountOwner
    ? "OWNER"
    : existing && TEAM_ROLES.includes(existing.role as TeamRole)
      ? (existing.role as TeamRole)
      : !identity.hasShopifyUser && currentCount === 0
        ? "OWNER"
        : "VIEWER";
  const now = new Date();
  const shouldTouch =
    !existing ||
    now.getTime() - existing.lastSeenAt.getTime() > 5 * 60_000 ||
    existing.email !== identity.email ||
    existing.firstName !== identity.firstName ||
    existing.lastName !== identity.lastName ||
    existing.accountOwner !== identity.accountOwner ||
    existing.collaborator !== identity.collaborator ||
    existing.role !== role;

  if (!shouldTouch && existing) return { ...existing, role: role as TeamRole };

  const member = await prisma.teamMember.upsert({
    where: {
      shop_shopifyUserId: {
        shop: session.shop,
        shopifyUserId: identity.shopifyUserId,
      },
    },
    create: {
      shop: session.shop,
      shopifyUserId: identity.shopifyUserId,
      email: identity.email,
      firstName: identity.firstName,
      lastName: identity.lastName,
      role,
      accountOwner: identity.accountOwner,
      collaborator: identity.collaborator,
      lastSeenAt: now,
    },
    update: {
      email: identity.email,
      firstName: identity.firstName,
      lastName: identity.lastName,
      ...(identity.accountOwner ? { role: "OWNER" } : {}),
      accountOwner: identity.accountOwner,
      collaborator: identity.collaborator,
      lastSeenAt: now,
    },
  });
  return { ...member, role: member.role as TeamRole };
}

export async function requireTeamPermission(
  session: AdminSessionLike,
  permission: TeamPermission,
) {
  const member = await ensureTeamMember(session);
  if (!roleHasPermission(member.role, permission)) {
    throw Response.json(
      {
        ok: false,
        error: "permission_denied",
        message: `${TEAM_ROLE_COPY[member.role].label} access does not allow this action. Ask a Configure3D Owner to change your role.`,
        role: member.role,
        requiredPermission: permission,
      },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }
  return member;
}

export async function syncDetectedShopifyStaff(shop: string) {
  const sessions = await prisma.session.findMany({
    where: { shop, isOnline: true, userId: { not: null } },
    orderBy: { expires: "desc" },
    select: {
      userId: true,
      email: true,
      firstName: true,
      lastName: true,
      accountOwner: true,
      collaborator: true,
    },
    take: 100,
  });
  const byUser = new Map<string, (typeof sessions)[number]>();
  for (const session of sessions) {
    if (!session.userId) continue;
    const id = session.userId.toString();
    if (!byUser.has(id)) byUser.set(id, session);
  }
  await Promise.all(
    [...byUser.entries()].map(([shopifyUserId, staff]) =>
      prisma.teamMember.upsert({
        where: { shop_shopifyUserId: { shop, shopifyUserId } },
        create: {
          shop,
          shopifyUserId,
          email: staff.email,
          firstName: staff.firstName,
          lastName: staff.lastName,
          role: staff.accountOwner ? "OWNER" : "VIEWER",
          accountOwner: staff.accountOwner ?? false,
          collaborator: staff.collaborator ?? false,
        },
        update: {
          email: staff.email,
          firstName: staff.firstName,
          lastName: staff.lastName,
          ...(staff.accountOwner ? { role: "OWNER" } : {}),
          accountOwner: staff.accountOwner ?? false,
          collaborator: staff.collaborator ?? false,
        },
      }),
    ),
  );
  return byUser.size;
}

export function teamMemberDisplayName(member: {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  shopifyUserId: string;
}) {
  const name = [member.firstName, member.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
  return name || member.email || `Shopify user ${member.shopifyUserId}`;
}
