CREATE TABLE IF NOT EXISTS "MerchantAccount" (
  "shop" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "onboardingStep" INTEGER NOT NULL DEFAULT 0,
  "onboardingCompletedAt" TIMESTAMP(3),
  "themeConfirmedAt" TIMESTAMP(3),
  "installedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "uninstalledAt" TIMESTAMP(3),
  "planKey" TEXT,
  "contactEmail" TEXT,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MerchantAccount_pkey" PRIMARY KEY ("shop")
);
CREATE INDEX IF NOT EXISTS "MerchantAccount_status_updatedAt_idx" ON "MerchantAccount"("status", "updatedAt");

CREATE TABLE IF NOT EXISTS "RuntimeEvent" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "configuratorProductId" TEXT,
  "shopifyProductId" TEXT,
  "eventType" TEXT NOT NULL,
  "sessionId" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RuntimeEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "RuntimeEvent_shop_createdAt_idx" ON "RuntimeEvent"("shop", "createdAt");
CREATE INDEX IF NOT EXISTS "RuntimeEvent_shop_eventType_createdAt_idx" ON "RuntimeEvent"("shop", "eventType", "createdAt");
CREATE INDEX IF NOT EXISTS "RuntimeEvent_configuratorProductId_createdAt_idx" ON "RuntimeEvent"("configuratorProductId", "createdAt");

CREATE TABLE IF NOT EXISTS "MerchantBackup" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "configuratorProductId" TEXT,
  "reason" TEXT NOT NULL,
  "snapshot" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MerchantBackup_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "MerchantBackup_shop_createdAt_idx" ON "MerchantBackup"("shop", "createdAt");
CREATE INDEX IF NOT EXISTS "MerchantBackup_configuratorProductId_createdAt_idx" ON "MerchantBackup"("configuratorProductId", "createdAt");

CREATE TABLE IF NOT EXISTS "QuoteRequest" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "configuratorProductId" TEXT NOT NULL,
  "publicId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "customerLabel" TEXT,
  "customerEmail" TEXT,
  "currency" TEXT NOT NULL,
  "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "configuration" JSONB NOT NULL,
  "bom" JSONB,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "QuoteRequest_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "QuoteRequest_publicId_key" ON "QuoteRequest"("publicId");
CREATE INDEX IF NOT EXISTS "QuoteRequest_shop_createdAt_idx" ON "QuoteRequest"("shop", "createdAt");
CREATE INDEX IF NOT EXISTS "QuoteRequest_configuratorProductId_createdAt_idx" ON "QuoteRequest"("configuratorProductId", "createdAt");
CREATE INDEX IF NOT EXISTS "QuoteRequest_shop_status_updatedAt_idx" ON "QuoteRequest"("shop", "status", "updatedAt");
