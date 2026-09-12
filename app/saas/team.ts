export const TEAM_ROLES = [
  "OWNER",
  "DESIGNER",
  "PRICING",
  "PRODUCTION",
  "VIEWER",
] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const TEAM_PERMISSIONS = [
  "view",
  "design",
  "pricing",
  "publish",
  "production",
  "quotes",
  "approval:request",
  "pricing:approve",
  "publish:approve",
  "team:manage",
  "developers:manage",
  "billing:manage",
  "settings:manage",
  "account:export",
  "library:import",
  "library:manage",
] as const;
export type TeamPermission = (typeof TEAM_PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<TeamRole, ReadonlySet<TeamPermission>> = {
  OWNER: new Set(TEAM_PERMISSIONS),
  DESIGNER: new Set(["view", "design", "approval:request", "library:import"]),
  PRICING: new Set([
    "view",
    "pricing",
    "quotes",
    "approval:request",
    "pricing:approve",
  ]),
  PRODUCTION: new Set(["view", "production", "library:import"]),
  VIEWER: new Set(["view"]),
};

export const TEAM_ROLE_COPY: Record<
  TeamRole,
  { label: string; description: string }
> = {
  OWNER: {
    label: "Owner",
    description:
      "Full access, publish approvals, billing, team roles, and developer integrations.",
  },
  DESIGNER: {
    label: "Designer",
    description:
      "Models, parts, finishes, customer choices, personalization, storefront experience, and review requests.",
  },
  PRICING: {
    label: "Pricing",
    description:
      "Pricing, rules, commerce logic, quote workflows, and pricing approvals.",
  },
  PRODUCTION: {
    label: "Production",
    description:
      "Production BOM and production-ready exports without editing product logic.",
  },
  VIEWER: {
    label: "Viewer",
    description:
      "Read-only access to configurators, analytics, health, and activity.",
  },
};

export function roleHasPermission(role: TeamRole, permission: TeamPermission) {
  return ROLE_PERMISSIONS[role].has(permission);
}
