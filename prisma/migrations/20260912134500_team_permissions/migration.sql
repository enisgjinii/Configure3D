CREATE TABLE "TeamMember" (
  "id" TEXT NOT NULL,
  "shop" TEXT NOT NULL,
  "shopifyUserId" TEXT NOT NULL,
  "email" TEXT,
  "firstName" TEXT,
  "lastName" TEXT,
  "role" TEXT NOT NULL DEFAULT 'VIEWER',
  "accountOwner" BOOLEAN NOT NULL DEFAULT false,
  "collaborator" BOOLEAN NOT NULL DEFAULT false,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "TeamMember_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TeamMember_shop_shopifyUserId_key" ON "TeamMember"("shop", "shopifyUserId");
CREATE INDEX "TeamMember_shop_role_idx" ON "TeamMember"("shop", "role");
CREATE INDEX "TeamMember_shop_lastSeenAt_idx" ON "TeamMember"("shop", "lastSeenAt");
