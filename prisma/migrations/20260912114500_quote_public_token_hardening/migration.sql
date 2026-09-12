-- Quote v1 used short internal IDs before public share links existed.
-- Quote v2 exposes tokenized public review URLs, so rotate all legacy IDs
-- to UUID-v4-derived 128-bit tokens before those links are used.
UPDATE "QuoteRequest"
SET "publicId" = REPLACE(gen_random_uuid()::text, '-', '')
WHERE LENGTH("publicId") < 20;
