CREATE TABLE "ApprovalRequest" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "configuratorProductId" TEXT NOT NULL,
  "configurationVersionId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "graphHash" TEXT NOT NULL,
  "requestedByMemberId" TEXT,
  "requestedByLabel" TEXT,
  "requestNote" TEXT,
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedByMemberId" TEXT,
  "resolvedByLabel" TEXT,
  "resolutionNote" TEXT,
  "resolvedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ApprovalRequest_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ApprovalRequest_shop_status_createdAt_idx" ON "ApprovalRequest"("shop", "status", "createdAt");
CREATE INDEX "ApprovalRequest_configuratorProductId_configurationVersionId_kind_createdAt_idx" ON "ApprovalRequest"("configuratorProductId", "configurationVersionId", "kind", "createdAt");
CREATE INDEX "ApprovalRequest_configurationVersionId_status_idx" ON "ApprovalRequest"("configurationVersionId", "status");
