import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  decryptDeveloperSecret,
  encryptDeveloperSecret,
  resolveDeveloperWebhookTarget,
  validateDeveloperWebhookUrl,
} from "./developer-platform.server";

const originalSecret = process.env.SHOPIFY_API_SECRET;

beforeAll(() => {
  process.env.SHOPIFY_API_SECRET = "configure3d-test-secret-not-production";
});

afterAll(() => {
  if (originalSecret === undefined) delete process.env.SHOPIFY_API_SECRET;
  else process.env.SHOPIFY_API_SECRET = originalSecret;
});

describe("developer platform security", () => {
  test("encrypts webhook signing secrets with authenticated encryption", () => {
    const encrypted = encryptDeveloperSecret("whsec_example");
    expect(encrypted).not.toContain("whsec_example");
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(decryptDeveloperSecret(encrypted)).toBe("whsec_example");
  });

  test.each([
    "http://example.com/hook",
    "https://localhost/hook",
    "https://127.0.0.1/hook",
    "https://10.0.0.1/hook",
    "https://169.254.169.254/latest/meta-data",
    "https://192.168.1.5/hook",
    "https://user:pass@example.com/hook",
  ])("rejects unsafe webhook target %s", async (url) => {
    await expect(validateDeveloperWebhookUrl(url)).rejects.toThrow();
  });

  test("accepts a literal public HTTPS address without DNS lookup ambiguity", async () => {
    const target = await resolveDeveloperWebhookTarget(
      "https://8.8.8.8/hook?source=c3d#ignored",
    );
    expect(target.url).toBe("https://8.8.8.8/hook?source=c3d");
    expect(target.addresses).toEqual([{ address: "8.8.8.8", family: 4 }]);
  });
});
