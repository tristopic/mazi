-- 0075_repeatable_blind_signature
--
-- A member draws one blind signature for each vote. When the answer was lost
-- on the way (a phone that dropped its connection), the server had recorded
-- the signature, the phone never received it, and the vote was gone for good.
--
-- The ledger now also keeps the SHA-256 of the blinded value that was signed.
-- The same request may be answered again: the same blinded value always gives
-- the same signature, so nobody gets a second ballot. The blinded value is
-- uniformly random and says nothing about the token inside it, so its hash
-- does not link the member to a ballot. NULL for signatures issued before.

ALTER TABLE "blind_sig_issuance" ADD COLUMN IF NOT EXISTS "request_hash" text;
