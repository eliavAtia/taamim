ALTER TABLE "reference_recordings" ADD COLUMN "sample_context" JSONB;

UPDATE "taamim"
SET "unicode_symbol" = '֥', "unicode_hex" = 'U+05A5'
WHERE "id" = 'seed-taam-maarich' AND "unicode_hex" = 'U+05BD';
