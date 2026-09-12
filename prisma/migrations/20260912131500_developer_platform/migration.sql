CREATE TABLE "DeveloperApiKey" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "keyPrefix" TEXT NOT NULL,
  "secretHash" TEXT NOT NULL,
  "scopes" TEXT[] NOT NULL,
  "lastUsedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeveloperApiKey_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DeveloperWebhookEndpoint" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "secretEncrypted" TEXT NOT NULL,
  "events" TEXT[] NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "failureCount" INTEGER NOT NULL DEFAULT 0,
  "lastDeliveryAt" TIMESTAMP(3),
  "lastStatus" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DeveloperWebhookEndpoint_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DeveloperWebhookDelivery" (
  "id" TEXT NOT NULL,
  "endpointId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "responseStatus" INTEGER,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deliveredAt" TIMESTAMP(3),
  CONSTRAINT "DeveloperWebhookDelivery_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DeveloperApiKey_keyPrefix_key" ON "DeveloperApiKey"("keyPrefix");
CREATE INDEX "DeveloperApiKey_shop_createdAt_idx" ON "DeveloperApiKey"("shop", "createdAt");
CREATE INDEX "DeveloperApiKey_shop_revokedAt_idx" ON "DeveloperApiKey"("shop", "revokedAt");
CREATE INDEX "DeveloperWebhookEndpoint_shop_active_idx" ON "DeveloperWebhookEndpoint"("shop", "active");
CREATE INDEX "DeveloperWebhookEndpoint_shop_createdAt_idx" ON "DeveloperWebhookEndpoint"("shop", "createdAt");
CREATE INDEX "DeveloperWebhookDelivery_endpointId_createdAt_idx" ON "DeveloperWebhookDelivery"("endpointId", "createdAt");
CREATE INDEX "DeveloperWebhookDelivery_status_createdAt_idx" ON "DeveloperWebhookDelivery"("status", "createdAt");

ALTER TABLE "DeveloperWebhookDelivery"
ADD CONSTRAINT "DeveloperWebhookDelivery_endpointId_fkey"
FOREIGN KEY ("endpointId") REFERENCES "DeveloperWebhookEndpoint"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
