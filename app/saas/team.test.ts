import { describe, expect, test } from "vitest";
import {
  roleHasPermission,
  TEAM_PERMISSIONS,
  TEAM_ROLES,
  type TeamPermission,
  type TeamRole,
} from "./team";

describe("team permissions", () => {
  test("owner has every permission", () => {
    for (const permission of TEAM_PERMISSIONS) {
      expect(roleHasPermission("OWNER", permission)).toBe(true);
    }
  });

  test.each<[TeamRole, TeamPermission, boolean]>([
    ["DESIGNER", "design", true],
    ["DESIGNER", "pricing", false],
    ["DESIGNER", "publish", false],
    ["PRICING", "pricing", true],
    ["PRICING", "quotes", true],
    ["PRICING", "design", false],
    ["PRODUCTION", "production", true],
    ["PRODUCTION", "publish", false],
    ["VIEWER", "view", true],
    ["VIEWER", "design", false],
    ["VIEWER", "billing:manage", false],
  ])("%s / %s => %s", (role, permission, expected) => {
    expect(roleHasPermission(role, permission)).toBe(expected);
  });

  test("role list is stable and explicit", () => {
    expect(TEAM_ROLES).toEqual([
      "OWNER",
      "DESIGNER",
      "PRICING",
      "PRODUCTION",
      "VIEWER",
    ]);
  });
});
