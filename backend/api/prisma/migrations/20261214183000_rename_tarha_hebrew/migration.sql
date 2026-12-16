UPDATE "taamim"
SET
  "name_hebrew" = replace("name_hebrew", 'תרחא', 'טרחא'),
  "description_hebrew" = replace("description_hebrew", 'תרחא', 'טרחא')
WHERE "name_hebrew" LIKE '%תרחא%' OR "description_hebrew" LIKE '%תרחא%';

UPDATE "course_units"
SET
  "title_hebrew" = replace("title_hebrew", 'תרחא', 'טרחא'),
  "description_hebrew" = replace("description_hebrew", 'תרחא', 'טרחא')
WHERE "title_hebrew" LIKE '%תרחא%' OR "description_hebrew" LIKE '%תרחא%';

UPDATE "lessons"
SET "title_hebrew" = replace("title_hebrew", 'תרחא', 'טרחא')
WHERE "title_hebrew" LIKE '%תרחא%';

UPDATE "lesson_items"
SET "prompt_hebrew" = replace("prompt_hebrew", 'תרחא', 'טרחא')
WHERE "prompt_hebrew" LIKE '%תרחא%';
