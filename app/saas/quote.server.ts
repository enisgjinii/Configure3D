import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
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

function money(value: number, currency: string) {
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

function wrapText(text: string, width = 74) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (`${current} ${word}`.trim().length > width && current) {
      lines.push(current);
      current = word;
    } else {
      current = `${current} ${word}`.trim();
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function buildQuotePdf(input: {
  quote: QuoteRequest;
  shareUrl: string;
}) {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const page = pdf.addPage([595.28, 841.89]);
  const { width, height } = page.getSize();
  let y = height - 56;

  const text = (
    value: string,
    options: {
      size?: number;
      bold?: boolean;
      muted?: boolean;
      x?: number;
    } = {},
  ) => {
    const size = options.size ?? 10;
    page.drawText(value, {
      x: options.x ?? 48,
      y,
      size,
      font: options.bold ? bold : regular,
      color: options.muted ? rgb(0.4, 0.42, 0.44) : rgb(0.12, 0.13, 0.14),
    });
    y -= size + 6;
  };

  text("Configure3D", { size: 11, bold: true, muted: true });
  text("Configuration Quote", { size: 24, bold: true });
  y -= 6;
  text(`Quote ${input.quote.publicId}`, { bold: true });
  text(quoteProductName(input.quote.configuration), { size: 15, bold: true });
  if (input.quote.customerLabel)
    text(`Prepared for: ${input.quote.customerLabel}`);
  text(`Status: ${effectiveQuoteStatus(input.quote)}`);
  text(`Created: ${input.quote.createdAt.toLocaleDateString("en-GB")}`);
  if (input.quote.expiresAt) {
    text(`Valid until: ${input.quote.expiresAt.toLocaleDateString("en-GB")}`);
  }

  y -= 10;
  page.drawLine({
    start: { x: 48, y },
    end: { x: width - 48, y },
    thickness: 1,
    color: rgb(0.88, 0.89, 0.9),
  });
  y -= 24;
  text("Commercial summary", { size: 13, bold: true });
  text(`Subtotal: ${money(input.quote.subtotal, input.quote.currency)}`);
  text(`Total: ${money(input.quote.total, input.quote.currency)}`, {
    size: 15,
    bold: true,
  });

  if (input.quote.notes) {
    y -= 8;
    text("Notes", { size: 13, bold: true });
    for (const line of wrapText(input.quote.notes)) text(line);
  }

  const bom = quoteBomItems(input.quote.bom);
  if (bom.length) {
    y -= 10;
    text("Production summary", { size: 13, bold: true });
    for (const item of bom.slice(0, 16)) {
      const label = `${item.quantity ?? 1} × ${item.name ?? "Component"}${item.sku ? ` · ${item.sku}` : ""}`;
      for (const line of wrapText(label, 76)) text(line, { size: 9 });
      if (y < 110) break;
    }
    if (bom.length > 16)
      text(`+ ${bom.length - 16} additional BOM items`, { muted: true });
  }

  y = Math.max(y - 18, 78);
  page.drawLine({
    start: { x: 48, y },
    end: { x: width - 48, y },
    thickness: 1,
    color: rgb(0.88, 0.89, 0.9),
  });
  y -= 20;
  text("Review this quote online", { bold: true });
  for (const line of wrapText(input.shareUrl, 86))
    text(line, { size: 8, muted: true });
  text("Generated from an immutable Configure3D quote snapshot.", {
    size: 8,
    muted: true,
  });

  return pdf.save();
}
