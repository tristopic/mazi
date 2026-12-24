-- 0078_deliberation_stamp
--
-- A number that grows with every act on a living text. Two readings with the
-- same number are the same page, so a member's browser asks «has anything
-- changed?» every few seconds without the text being sent again.

ALTER TABLE "deliberations" ADD COLUMN IF NOT EXISTS "stamp" integer NOT NULL DEFAULT 0;
