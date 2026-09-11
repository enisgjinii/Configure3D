-- Query-path indexes for the embedded Shopify admin experience.
CREATE INDEX IF NOT EXISTS "cfgver_product_stage_version_idx"
  ON "ConfigurationVersion"("configuratorProductId", "stage", "versionNumber" DESC);

CREATE INDEX IF NOT EXISTS "modelasset_product_updated_idx"
  ON "ModelAsset"("configuratorProductId", "updatedAt" DESC);

CREATE INDEX IF NOT EXISTS "material_shop_category_name_idx"
  ON "MaterialPreset"("shop", "category", "name");
