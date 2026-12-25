-- 0082_proposal_document_media
--
-- The form and the route let a member attach a document to a proposal, but the
-- table took only podcasts and videos (0026), so every document failed.
--
-- NOT VALID: the rows already there are not read, so this takes no time and
-- cannot fail on an older database. New rows are checked as always.
ALTER TABLE "proposal_media" DROP CONSTRAINT IF EXISTS "proposal_media_kind_check";
ALTER TABLE "proposal_media" ADD CONSTRAINT "proposal_media_kind_check" CHECK ("kind" IN ('podcast', 'video', 'document')) NOT VALID;
