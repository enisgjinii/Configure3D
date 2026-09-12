import { describe, expect, test } from "vitest";
import { PLANS, savedConfigurationCapacity } from "./plans";

describe("plan storage limits", () => {
  test.each(["starter", "growth", "scale"] as const)(
    "enforces %s saved configuration limit",
    (key) => {
      const limit = PLANS[key].savedConfigurationLimit;
      expect(savedConfigurationCapacity(key, limit - 1)).toMatchObject({
        allowed: true,
        remaining: 1,
        limit,
      });
      expect(savedConfigurationCapacity(key, limit)).toMatchObject({
        allowed: false,
        remaining: 0,
        limit,
      });
      expect(savedConfigurationCapacity(key, limit + 10)).toMatchObject({
        allowed: false,
        remaining: 0,
        limit,
      });
    },
  );

  test("normalizes invalid negative usage", () => {
    expect(savedConfigurationCapacity("starter", -99).count).toBe(0);
  });
});
