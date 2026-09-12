import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const publicId = params.publicId;
  if (!publicId || !/^[A-Za-z0-9_-]{20,64}$/.test(publicId)) {
    throw new Response("Quote not found", { status: 404 });
  }
  const quote = await prisma.quoteRequest.findUnique({ where: { publicId } });
  if (!quote) throw new Response("Quote not found", { status: 404 });
  const origin = new URL(request.url).origin;
  const { buildQuotePdf } = await import("../saas/quote-pdf.server");
  const bytes = await buildQuotePdf({
    quote,
    shareUrl: `${origin}/quote/${quote.publicId}`,
  });
  return new Response(bytes.slice().buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="configure3d-quote-${quote.publicId.slice(0, 10)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
};
