import { describe, expect, test } from "vitest";
import {
  classifyRecoveryError,
  routeRecoveryContext,
  sanitizeDiagnosticMessage,
} from "./error-recovery";

describe("error recovery", () => {
  test("classifies transient service errors for guarded auto retry", () => {
    expect(classifyRecoveryError(503)).toMatchObject({
      category: "unavailable",
      autoRetry: true,
      retryable: true,
      code: "C3D-SERVICE-503",
    });
  });

  test("keeps permission and missing-record errors non automatic", () => {
    expect(classifyRecoveryError(403).autoRetry).toBe(false);
    expect(classifyRecoveryError(404).retryable).toBe(false);
  });

  test("uses contextual safe fallbacks", () => {
    expect(routeRecoveryContext("/app/products/abc")).toMatchObject({
      area: "Product workspace",
      fallbackPath: "/app/products",
    });
    expect(routeRecoveryContext("/app/billing")).toMatchObject({
      area: "Billing",
      fallbackPath: "/app/settings",
    });
  });

  test("redacts credentials from diagnostic messages", () => {
    const value = sanitizeDiagnosticMessage(
      "Bearer abc.DEF token=supersecret c3d_live_123456 shpat_abcdef",
    );
    expect(value).not.toContain("abc.DEF");
    expect(value).not.toContain("supersecret");
    expect(value).not.toContain("123456");
    expect(value).not.toContain("abcdef");
    expect(value).toContain("[redacted]");
  });
});
