-- TrueLabel Feature F17 Migration (PostgreSQL / Supabase)
-- Adds nullable subCategory column to food_products for granular better-fit alternative matching
-- and indexes (status, category, "subCategory", "qualityScore" DESC) for filtered lookups.

ALTER TABLE food_products
  ADD COLUMN IF NOT EXISTS "subCategory" VARCHAR(80) NULL;

CREATE INDEX IF NOT EXISTS idx_food_products_cat_subcat_score
  ON food_products (status, category, "subCategory", "qualityScore" DESC);
