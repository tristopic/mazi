-- 0081_vote_lock_election
--
-- A living text votes more than once, and its proposal stays 'voting' when the
-- change vote is counted and the final vote opens at once. A ballot of the
-- change vote that was waiting for the lock saw 'voting', was accepted, and was
-- left out of the count that had just been made.
--
-- This form of the function also tells when that very election is open. Times
-- are in milliseconds, and `at` is this database's own time once the lock is
-- held, so servers whose clocks differ agree. An election that was counted, or
-- never was, has no times.
--
-- The lock and the election are read by two statements on purpose: the second
-- sees what was committed while the first waited.
--
-- The one-argument form (0080) stays, for proposals that vote once and for a
-- server that still runs the earlier code.
CREATE OR REPLACE FUNCTION public.lock_proposal_for_vote(
  proposal integer, election integer,
  OUT status text, OUT opens_at double precision, OUT closes_at double precision, OUT at double precision
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  SELECT p.status::text INTO status FROM public.proposals p WHERE p.id = proposal FOR UPDATE;
  SELECT extract(epoch FROM e.opens_at) * 1000, extract(epoch FROM e.closes_at) * 1000 INTO opens_at, closes_at
    FROM public.deliberation_elections e
    WHERE e.proposal_id = proposal AND e.no = election AND e.closed_at IS NULL;
  at := extract(epoch FROM clock_timestamp()) * 1000;
END $$;
