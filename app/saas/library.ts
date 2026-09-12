export const LIBRARY_KINDS = [
  "MATERIAL",
  "TEMPLATE",
  "MODEL",
  "PRODUCTION",
] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

export const LIBRARY_KIND_COPY: Record<
  LibraryKind,
  { label: string; description: string }
> = {
  MATERIAL: {
    label: "Finish",
    description: "Reusable material/PBR preset copied into another store.",
  },
  TEMPLATE: {
    label: "Template",
    description: "Frozen customer-choice scaffolding applied additively.",
  },
  MODEL: {
    label: "3D model",
    description:
      "Approved GLB copied into the destination store’s Shopify Files.",
  },
  PRODUCTION: {
    label: "Production definition",
    description:
      "Versioned BOM snapshot for production and integration handoff.",
  },
};

export function isOrganizationInviteCode(value: string) {
  return /^c3d_org_[A-Za-z0-9_-]{20,}$/.test(value.trim());
}

export function isSafeLibraryModelUrl(raw: string) {
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      (url.hostname === "cdn.shopify.com" ||
        url.hostname.endsWith(".shopifycdn.com"))
    );
  } catch {
    return false;
  }
}

export function isBinaryGlb(bytes: Uint8Array) {
  return (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x67 &&
    bytes[1] === 0x6c &&
    bytes[2] === 0x54 &&
    bytes[3] === 0x46
  );
}
