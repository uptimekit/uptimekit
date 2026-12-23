ALTER TABLE "ssl_certificate_notification" ADD COLUMN "valid_to" text;--> statement-breakpoint
-- Status pages could be linked to monitors and incidents of other organizations.
DELETE FROM "status_page_monitor" link
USING "status_page" page, "monitor"
WHERE page."id" = link."status_page_id"
	AND "monitor"."id" = link."monitor_id"
	AND "monitor"."organization_id" <> page."organization_id";
--> statement-breakpoint
DELETE FROM "status_page_report_monitor" link
USING "status_page_report" report, "status_page" page, "monitor"
WHERE report."id" = link."report_id"
	AND page."id" = report."status_page_id"
	AND "monitor"."id" = link."monitor_id"
	AND "monitor"."organization_id" <> page."organization_id";
--> statement-breakpoint
DELETE FROM "incident_status_page" link
USING "status_page" page, "incident"
WHERE page."id" = link."status_page_id"
	AND "incident"."id" = link."incident_id"
	AND "incident"."organization_id" <> page."organization_id";
--> statement-breakpoint
-- Only instance admins may set up sign-in providers now. Turn off the ones of
-- organizations that no instance admin manages, until one approves them.
UPDATE "organization_oidc_provider" provider
SET "enabled" = false, "updated_at" = now()
WHERE NOT EXISTS (
	SELECT 1
	FROM "member"
	JOIN "user" ON "user"."id" = "member"."user_id"
	WHERE "member"."organization_id" = provider."organization_id"
		AND "member"."role" IN ('owner', 'admin')
		AND 'admin' = ANY (string_to_array("user"."role", ','))
);
