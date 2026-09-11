-- CreateTable
CREATE TABLE "ConfiguratorProduct" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "shopifyProductId" TEXT NOT NULL,
    "shopifyHandle" TEXT,
    "title" TEXT NOT NULL,
    "activeVersionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConfiguratorProduct_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ConfigurationVersion" (
    "id" TEXT NOT NULL,
    "configuratorProductId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "stage" TEXT NOT NULL DEFAULT 'DRAFT',
    "graph" JSONB NOT NULL,
    "modelReport" JSONB,
    "compiledRules" JSONB,
    "pricingSnapshot" JSONB,
    "qaReport" JSONB,
    "changeSummary" TEXT,
    "createdBy" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ConfigurationVersion_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ModelAsset" (
    "id" TEXT NOT NULL,
    "configuratorProductId" TEXT NOT NULL,
    "shopifyFileId" TEXT,
    "sourceUrl" TEXT NOT NULL,
    "originalFilename" TEXT NOT NULL,
    "sizeBytes" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'READY',
    "report" JSONB,
    "optimizationReport" JSONB,
    "isOriginal" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ModelAsset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MaterialPreset" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'Custom',
    "kind" TEXT NOT NULL DEFAULT 'PBR',
    "swatch" TEXT,
    "thumbnailUrl" TEXT,
    "definition" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MaterialPreset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SavedConfiguration" (
    "id" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "configuratorProductId" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "state" JSONB NOT NULL,
    "pricing" JSONB,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "SavedConfiguration_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "actor" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ConfiguratorProduct_shop_shopifyProductId_key" ON "ConfiguratorProduct"("shop", "shopifyProductId");
CREATE INDEX "ConfiguratorProduct_shop_updatedAt_idx" ON "ConfiguratorProduct"("shop", "updatedAt");
CREATE UNIQUE INDEX "ConfigurationVersion_configuratorProductId_versionNumber_key" ON "ConfigurationVersion"("configuratorProductId", "versionNumber");
CREATE INDEX "ConfigurationVersion_configuratorProductId_stage_idx" ON "ConfigurationVersion"("configuratorProductId", "stage");
CREATE INDEX "ModelAsset_configuratorProductId_createdAt_idx" ON "ModelAsset"("configuratorProductId", "createdAt");
CREATE INDEX "MaterialPreset_shop_category_idx" ON "MaterialPreset"("shop", "category");
CREATE UNIQUE INDEX "MaterialPreset_shop_name_category_key" ON "MaterialPreset"("shop", "name", "category");
CREATE UNIQUE INDEX "SavedConfiguration_publicId_key" ON "SavedConfiguration"("publicId");
CREATE INDEX "SavedConfiguration_shop_createdAt_idx" ON "SavedConfiguration"("shop", "createdAt");
CREATE INDEX "SavedConfiguration_configuratorProductId_createdAt_idx" ON "SavedConfiguration"("configuratorProductId", "createdAt");
CREATE INDEX "AuditLog_shop_createdAt_idx" ON "AuditLog"("shop", "createdAt");
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");

ALTER TABLE "ConfigurationVersion" ADD CONSTRAINT "ConfigurationVersion_configuratorProductId_fkey" FOREIGN KEY ("configuratorProductId") REFERENCES "ConfiguratorProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ConfiguratorProduct" ADD CONSTRAINT "ConfiguratorProduct_activeVersionId_fkey" FOREIGN KEY ("activeVersionId") REFERENCES "ConfigurationVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ModelAsset" ADD CONSTRAINT "ModelAsset_configuratorProductId_fkey" FOREIGN KEY ("configuratorProductId") REFERENCES "ConfiguratorProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SavedConfiguration" ADD CONSTRAINT "SavedConfiguration_configuratorProductId_fkey" FOREIGN KEY ("configuratorProductId") REFERENCES "ConfiguratorProduct"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SavedConfiguration" ADD CONSTRAINT "SavedConfiguration_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "ConfigurationVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
