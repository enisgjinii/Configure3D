CREATE TABLE "Organization" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "ownerShop" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Organization_ownerShop_idx" ON "Organization"("ownerShop");

CREATE TABLE "OrganizationStore" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "label" TEXT,
  "joinedByLabel" TEXT,
  "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrganizationStore_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OrganizationStore_shop_key" ON "OrganizationStore"("shop");
CREATE INDEX "OrganizationStore_organizationId_joinedAt_idx" ON "OrganizationStore"("organizationId", "joinedAt");
ALTER TABLE "OrganizationStore" ADD CONSTRAINT "OrganizationStore_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "OrganizationInvite" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "createdByShop" TEXT NOT NULL,
  "createdByLabel" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "usedByShop" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrganizationInvite_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OrganizationInvite_codeHash_key" ON "OrganizationInvite"("codeHash");
CREATE INDEX "OrganizationInvite_organizationId_expiresAt_idx" ON "OrganizationInvite"("organizationId", "expiresAt");
ALTER TABLE "OrganizationInvite" ADD CONSTRAINT "OrganizationInvite_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "SharedLibraryItem" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "sourceShop" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "sourceEntityId" TEXT,
  "snapshot" JSONB NOT NULL,
  "approvedByLabel" TEXT,
  "status" TEXT NOT NULL DEFAULT 'APPROVED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SharedLibraryItem_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SharedLibraryItem_organizationId_kind_createdAt_idx" ON "SharedLibraryItem"("organizationId", "kind", "createdAt");
CREATE INDEX "SharedLibraryItem_sourceShop_sourceEntityId_idx" ON "SharedLibraryItem"("sourceShop", "sourceEntityId");
ALTER TABLE "SharedLibraryItem" ADD CONSTRAINT "SharedLibraryItem_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "LibraryImport" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "sharedLibraryItemId" TEXT NOT NULL,
  "destinationShop" TEXT NOT NULL,
  "destinationEntityType" TEXT,
  "destinationEntityId" TEXT,
  "importedByLabel" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LibraryImport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LibraryImport_organizationId_destinationShop_createdAt_idx" ON "LibraryImport"("organizationId", "destinationShop", "createdAt");
CREATE INDEX "LibraryImport_sharedLibraryItemId_createdAt_idx" ON "LibraryImport"("sharedLibraryItemId", "createdAt");
ALTER TABLE "LibraryImport" ADD CONSTRAINT "LibraryImport_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LibraryImport" ADD CONSTRAINT "LibraryImport_sharedLibraryItemId_fkey" FOREIGN KEY ("sharedLibraryItemId") REFERENCES "SharedLibraryItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
