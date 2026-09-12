import type { QuoteRequest } from "@prisma/client";

type QuoteSnapshot = {
  product?: { name?: string; shopifyProductId?: string };
};

type BomSnapshot = {
  items?: Array<{
    name?: string;
    sku?: string | null;
    quantity?: number;
  }>;
};

export const QUOTE_STATUSES = [
  "DRAFT",
  "SENT",
  "ACCEPTED",
  "DECLINED",
  "CONVERTED",
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export function effectiveQuoteStatus(
  quote: Pick<QuoteRequest, "status" | "expiresAt">,
): QuoteStatus | "EXPIRED" {
  if (
    quote.expiresAt &&
    quote.expiresAt.getTime() < Date.now() &&
    !["ACCEPTED", "DECLINED", "CONVERTED"].includes(quote.status)
  ) {
    return "EXPIRED";
  }
  return QUOTE_STATUSES.includes(quote.status as QuoteStatus)
    ? (quote.status as QuoteStatus)
    : "DRAFT";
}

export function quoteProductName(configuration: unknown) {
  const snapshot =
    configuration && typeof configuration === "object"
      ? (configuration as QuoteSnapshot)
      : {};
  return snapshot.product?.name || "Configured product";
}

export function quoteBomItems(bom: unknown) {
  const snapshot = bom && typeof bom === "object" ? (bom as BomSnapshot) : {};
  return Array.isArray(snapshot.items) ? snapshot.items : [];
}
