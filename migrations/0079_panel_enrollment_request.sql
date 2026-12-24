-- 0079_panel_enrollment_request
--
-- The panel's enrolment had the fault that 0075 removed from the vote: when
-- the answer was lost on the way, the member was recorded as enrolled and
-- held nothing, for good. The ledger now keeps the SHA-256 of the blinded
-- value that was signed, so the same request can be answered again. The
-- blinded value is uniformly random: its hash says nothing about the panel
-- identity inside it. NULL for enrolments made before.

ALTER TABLE "panel_enrollments" ADD COLUMN IF NOT EXISTS "request_hash" text;
