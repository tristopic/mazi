-- 0083_no_draw_by_default
--
-- Drawing members by lot is off everywhere, and each community may switch it
-- on for each use. Three new switches, all off; the fourth use, the drawn body
-- that writes a final text, is a value of synthesis_mode, and communities that
-- had it go to 'vote': the members decide on each rejected amendment that
-- many of them support. Nothing in here writes with AI.
ALTER TABLE "communities" ADD COLUMN IF NOT EXISTS "draw_text_check" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "communities" ADD COLUMN IF NOT EXISTS "draw_count_check" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "communities" ADD COLUMN IF NOT EXISTS "draw_groups" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "communities" ALTER COLUMN "synthesis_mode" SET DEFAULT 'vote';
--> statement-breakpoint
UPDATE "communities" SET "synthesis_mode" = 'vote' WHERE "synthesis_mode" = 'sortition';
--> statement-breakpoint
-- A vote cast in an autonomous community for the option as it was before this
-- choice existed would switch the drawn body back on at the next count.
DELETE FROM "community_setting_votes" WHERE "setting_key" = 'synthesisMode' AND "choice_value" = 'sortition';
--> statement-breakpoint
-- The rules of the living text that need to remember something.
ALTER TABLE "deliberation_items" ADD COLUMN IF NOT EXISTS "seated_at" timestamp;
--> statement-breakpoint
ALTER TABLE "deliberation_items" ADD COLUMN IF NOT EXISTS "extended_no" integer;
--> statement-breakpoint
ALTER TABLE "deliberations" ADD COLUMN IF NOT EXISTS "kept" jsonb;
--> statement-breakpoint
-- The mode a co-drafting started with: a change of the setting is for the next one.
ALTER TABLE "proposals" ADD COLUMN IF NOT EXISTS "synthesis_mode" text;
