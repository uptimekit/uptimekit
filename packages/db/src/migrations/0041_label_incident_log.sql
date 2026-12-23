-- These lines were saved as comments, like the updates people write for visitors.
-- Status pages tell the two apart by type, so names of the team stay private.
UPDATE "incident_activity"
SET "type" = 'event'
WHERE "type" = 'comment'
  AND "message" ~ '^Incident (created|acknowledged|resolved) by ';
