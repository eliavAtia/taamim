INSERT INTO "lessons" ("id", "unit_id", "title_hebrew", "order_index", "created_at")
SELECT 'seed-lesson-u1-l13', 'seed-unit-001', 'המילה החופשית', 5, CURRENT_TIMESTAMP
WHERE EXISTS (SELECT 1 FROM "course_units" WHERE "id" = 'seed-unit-001')
ON CONFLICT ("id") DO NOTHING;
