ALTER TABLE "QuoteRequest"
  ADD COLUMN IF NOT EXISTS "internalNotes" TEXT,
  ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "convertedAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "QuoteRequest_shop_expiresAt_idx"
  ON "QuoteRequest"("shop", "expiresAt");
