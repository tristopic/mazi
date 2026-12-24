-- 0080_vote_lock
--
-- Anonymous ballots are cast by a database user of their own (VOTE_DATABASE_URL)
-- that cannot read who the members are. A ballot first locks its proposal, and
-- PostgreSQL lets only a user who may change a row lock it, so every anonymous
-- ballot was refused there: "permission denied for table proposals".
--
-- This function locks the row and tells its status, and does nothing else. It
-- runs with the rights of its owner, so the voting user needs none on proposals.
CREATE OR REPLACE FUNCTION public.lock_proposal_for_vote(proposal integer) RETURNS text
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$ SELECT status::text FROM public.proposals WHERE id = proposal FOR UPDATE $$;
