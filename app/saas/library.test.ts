import { describe, expect, test } from "vitest";
import {
  isBinaryGlb,
  isOrganizationInviteCode,
  isSafeLibraryModelUrl,
} from "./library";

describe("organization library guards", () => {
  test("accepts only Configure3D organization invite format", () => {
    expect(
      isOrganizationInviteCode("c3d_org_abcdefghijklmnopqrstuvwxyz123456"),
    ).toBe(true);
    expect(isOrganizationInviteCode("not-an-invite")).toBe(false);
    expect(isOrganizationInviteCode("c3d_org_short")).toBe(false);
  });

  test.each([
    "https://cdn.shopify.com/files/model.glb",
    "https://abc.shopifycdn.com/model.glb",
  ])("accepts Shopify CDN model source %s", (url) => {
    expect(isSafeLibraryModelUrl(url)).toBe(true);
  });

  test.each([
    "http://cdn.shopify.com/model.glb",
    "https://example.com/model.glb",
    "https://cdn.shopify.com.evil.example/model.glb",
    "file:///tmp/model.glb",
  ])("rejects unsafe model source %s", (url) => {
    expect(isSafeLibraryModelUrl(url)).toBe(false);
  });

  test("checks the binary glTF header before cross-store copy", () => {
    const glb = new Uint8Array(12);
    glb.set([0x67, 0x6c, 0x54, 0x46], 0);
    expect(isBinaryGlb(glb)).toBe(true);
    expect(isBinaryGlb(new Uint8Array([1, 2, 3, 4]))).toBe(false);
  });
});
