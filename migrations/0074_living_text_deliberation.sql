-- 0074_living_text_deliberation
--
-- The «ζωντανό κείμενο» track: a published text cut into paragraphs that
-- members improve, object to and ask about, then two ranked ballots. The
-- rules are in shared/living/; docs/LIVING_TEXT.md explains the whole.
--
-- Everything is new tables, except that a proposal may now hold more than
-- one anonymous election (the change ballot and the final one):
--   * blind_sig_keys and blind_sig_issuance get a `round`;
--   * a token may be used again to change a ballot until voting ends. The
--     earlier row stays in the chain, marked as superseded, so the unique
--     index looks only at rows that count.

CREATE TABLE IF NOT EXISTS "deliberations" (
  "proposal_id" integer PRIMARY KEY REFERENCES "proposals"("id") ON DELETE CASCADE,
  "community_id" integer NOT NULL REFERENCES "communities"("id") ON DELETE CASCADE,
  "step" smallint DEFAULT 0 NOT NULL,
  "cycle" smallint DEFAULT 1 NOT NULL,
  "rules" jsonb NOT NULL,
  "test_pace" boolean DEFAULT false NOT NULL,
  "opened_at" timestamp,
  "tidy_at" timestamp,
  "quiet_at" timestamp,
  "freeze_at" timestamp,
  "lock_at" timestamp,
  "locked_at" timestamp,
  "step_due_at" timestamp,
  "next_due_at" timestamp,
  "version_major" smallint DEFAULT 0 NOT NULL,
  "version_minor" integer DEFAULT 0 NOT NULL,
  "improvement_seq" integer DEFAULT 0 NOT NULL,
  "objection_seq" integer DEFAULT 0 NOT NULL,
  "question_seq" integer DEFAULT 0 NOT NULL,
  "source_seq" integer DEFAULT 0 NOT NULL,
  "comment_seq" integer DEFAULT 0 NOT NULL,
  "election_no" smallint DEFAULT 0 NOT NULL,
  "outcome" text,
  "closed_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberations_community_id_idx" ON "deliberations" ("community_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberations_next_due_at_idx" ON "deliberations" ("next_due_at") WHERE "next_due_at" IS NOT NULL;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_versions" (
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "major" smallint NOT NULL,
  "minor" integer NOT NULL,
  "cycle" smallint NOT NULL,
  "kind" text NOT NULL,
  "item_id" integer,
  "text_hash" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("proposal_id", "major", "minor")
);
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_blocks" (
  "id" serial PRIMARY KEY,
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "cycle" smallint NOT NULL,
  "position" integer NOT NULL,
  "kind" text NOT NULL,
  "code" text,
  "article" text,
  "marker" text,
  "text" text NOT NULL,
  "rev" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliberation_blocks_position_unique" ON "deliberation_blocks" ("proposal_id", "cycle", "position");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliberation_blocks_code_unique" ON "deliberation_blocks" ("proposal_id", "cycle", "code") WHERE "code" IS NOT NULL;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_block_revisions" (
  "block_id" integer NOT NULL REFERENCES "deliberation_blocks"("id") ON DELETE CASCADE,
  "rev" integer NOT NULL,
  "text" text NOT NULL,
  "major" smallint NOT NULL,
  "minor" integer NOT NULL,
  "item_id" integer,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("block_id", "rev")
);
--> statement-breakpoint

-- An improvement (Β-024), an objection (Ε-008) or a question (Ερ-012).
CREATE TABLE IF NOT EXISTS "deliberation_items" (
  "id" serial PRIMARY KEY,
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "cycle" smallint NOT NULL,
  "type" text NOT NULL,
  "code" text NOT NULL,
  "block_id" integer REFERENCES "deliberation_blocks"("id") ON DELETE CASCADE,
  "parent_id" integer REFERENCES "deliberation_items"("id") ON DELETE SET NULL,
  "variant_seq" integer DEFAULT 0 NOT NULL,
  "target_id" integer REFERENCES "deliberation_items"("id") ON DELETE CASCADE,
  "author_id" integer NOT NULL REFERENCES "users"("id"),
  "owner_id" integer NOT NULL REFERENCES "users"("id"),
  "title" text,
  "body" text DEFAULT '' NOT NULL,
  "quote" text,
  "text" text,
  "base_rev" integer,
  "rev" integer DEFAULT 1 NOT NULL,
  "path" text DEFAULT 'fast' NOT NULL,
  "needs" integer[] DEFAULT '{}' NOT NULL,
  "issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "support_count" integer DEFAULT 0 NOT NULL,
  "metoo_count" integer DEFAULT 0 NOT NULL,
  "answer_count" integer DEFAULT 0 NOT NULL,
  "comment_count" integer DEFAULT 0 NOT NULL,
  "window_no" integer DEFAULT 0 NOT NULL,
  "window_ends_at" timestamp,
  "queued_at" timestamp,
  "diverted_at" timestamp,
  "in_window_no" integer,
  "needs_rebase_since" timestamp,
  "withdrawn_at" timestamp,
  "withdrawn_reason" text,
  "merged_at" timestamp,
  "merged_via_id" integer REFERENCES "deliberation_items"("id") ON DELETE SET NULL,
  "outcome" text,
  "solved_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliberation_items_code_unique" ON "deliberation_items" ("proposal_id", "code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_items_block_id_idx" ON "deliberation_items" ("block_id", "type");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_items_target_id_idx" ON "deliberation_items" ("target_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_items_parent_id_idx" ON "deliberation_items" ("parent_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_items_author_id_idx" ON "deliberation_items" ("author_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_items_owner_id_idx" ON "deliberation_items" ("owner_id", "proposal_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_items_merged_via_id_idx" ON "deliberation_items" ("merged_via_id");
--> statement-breakpoint
-- One paragraph, one 3-day period at a time: whatever the code does, the database refuses a second one.
CREATE UNIQUE INDEX IF NOT EXISTS "deliberation_items_one_window" ON "deliberation_items" ("block_id") WHERE "window_ends_at" IS NOT NULL;
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_item_revisions" (
  "item_id" integer NOT NULL REFERENCES "deliberation_items"("id") ON DELETE CASCADE,
  "rev" integer NOT NULL,
  "text" text,
  "body" text NOT NULL,
  "base_rev" integer,
  "why" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("item_id", "rev")
);
--> statement-breakpoint

-- «Αυτή η βελτίωση λύνει το σημείο n της ένστασης».
CREATE TABLE IF NOT EXISTS "deliberation_solutions" (
  "objection_id" integer NOT NULL REFERENCES "deliberation_items"("id") ON DELETE CASCADE,
  "issue_no" smallint NOT NULL,
  "improvement_id" integer NOT NULL REFERENCES "deliberation_items"("id") ON DELETE CASCADE,
  PRIMARY KEY ("objection_id", "issue_no", "improvement_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_solutions_improvement_id_idx" ON "deliberation_solutions" ("improvement_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_supports" (
  "item_id" integer NOT NULL REFERENCES "deliberation_items"("id") ON DELETE CASCADE,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "rev" integer NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("item_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_supports_user_id_idx" ON "deliberation_supports" ("user_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_comments" (
  "id" serial PRIMARY KEY,
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "code" text NOT NULL,
  "block_id" integer REFERENCES "deliberation_blocks"("id") ON DELETE CASCADE,
  "item_id" integer REFERENCES "deliberation_items"("id") ON DELETE CASCADE,
  "parent_id" integer REFERENCES "deliberation_comments"("id") ON DELETE CASCADE,
  "depth" smallint DEFAULT 1 NOT NULL,
  "kind" text DEFAULT 'comment' NOT NULL,
  "author_id" integer NOT NULL REFERENCES "users"("id"),
  "body" text NOT NULL,
  "useful_count" integer DEFAULT 0 NOT NULL,
  "withdrawn_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliberation_comments_code_unique" ON "deliberation_comments" ("proposal_id", "code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_comments_block_id_idx" ON "deliberation_comments" ("block_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_comments_item_id_idx" ON "deliberation_comments" ("item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_comments_parent_id_idx" ON "deliberation_comments" ("parent_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_comments_author_id_idx" ON "deliberation_comments" ("author_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_arguments" (
  "id" serial PRIMARY KEY,
  "item_id" integer NOT NULL REFERENCES "deliberation_items"("id") ON DELETE CASCADE,
  "side" text NOT NULL,
  "author_id" integer NOT NULL REFERENCES "users"("id"),
  "body" text NOT NULL,
  "useful_count" integer DEFAULT 0 NOT NULL,
  "withdrawn_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_arguments_item_id_idx" ON "deliberation_arguments" ("item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_arguments_author_id_idx" ON "deliberation_arguments" ("author_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_sources" (
  "id" serial PRIMARY KEY,
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "code" text NOT NULL,
  "block_id" integer REFERENCES "deliberation_blocks"("id") ON DELETE CASCADE,
  "item_id" integer REFERENCES "deliberation_items"("id") ON DELETE CASCADE,
  "title" text NOT NULL,
  "url" text,
  "note" text,
  "added_by" integer NOT NULL REFERENCES "users"("id"),
  "challenge_count" integer DEFAULT 0 NOT NULL,
  "withdrawn_at" timestamp,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliberation_sources_code_unique" ON "deliberation_sources" ("proposal_id", "code");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_sources_block_id_idx" ON "deliberation_sources" ("block_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_sources_item_id_idx" ON "deliberation_sources" ("item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_sources_added_by_idx" ON "deliberation_sources" ("added_by");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_source_challenges" (
  "source_id" integer NOT NULL REFERENCES "deliberation_sources"("id") ON DELETE CASCADE,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "reason" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("source_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_source_challenges_user_id_idx" ON "deliberation_source_challenges" ("user_id");
--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "deliberation_opinions" (
  "item_id" integer NOT NULL REFERENCES "deliberation_items"("id") ON DELETE CASCADE,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "stance" text NOT NULL,
  "reason" text NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("item_id", "user_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_opinions_user_id_idx" ON "deliberation_opinions" ("user_id");
--> statement-breakpoint

-- «Κι εγώ», «Χρήσιμο», «Ακολουθώ», «Αποθήκευση»: one per member and target.
CREATE TABLE IF NOT EXISTS "deliberation_marks" (
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "target" text NOT NULL,
  "target_id" integer NOT NULL,
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "created_at" timestamp DEFAULT now() NOT NULL,
  PRIMARY KEY ("user_id", "kind", "target", "target_id")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_marks_proposal_id_idx" ON "deliberation_marks" ("proposal_id", "user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_marks_target_idx" ON "deliberation_marks" ("target", "target_id", "kind");
--> statement-breakpoint

-- One anonymous election: its questions, dates and, once closed, its count.
CREATE TABLE IF NOT EXISTS "deliberation_elections" (
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "no" smallint NOT NULL,
  "kind" text NOT NULL,
  "cycle" smallint NOT NULL,
  "ballot" jsonb NOT NULL,
  "eligible" integer NOT NULL,
  "members_until" timestamp NOT NULL,
  "opens_at" timestamp NOT NULL,
  "closes_at" timestamp NOT NULL,
  "closed_at" timestamp,
  "result" jsonb,
  PRIMARY KEY ("proposal_id", "no")
);
--> statement-breakpoint

-- The two members drawn to check a count and the text it made.
CREATE TABLE IF NOT EXISTS "deliberation_checks" (
  "id" serial PRIMARY KEY,
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "election_no" smallint NOT NULL,
  "user_id" integer NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "drawn_at" timestamp NOT NULL,
  "due_at" timestamp NOT NULL,
  "replaced_at" timestamp,
  "done_at" timestamp,
  "verdict" text,
  "note" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "deliberation_checks_member_unique" ON "deliberation_checks" ("proposal_id", "election_no", "user_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_checks_user_id_idx" ON "deliberation_checks" ("user_id");
--> statement-breakpoint

-- Two paragraphs that do not stand together (step 8), or a disputed count (step 10).
CREATE TABLE IF NOT EXISTS "deliberation_flags" (
  "id" serial PRIMARY KEY,
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "election_no" smallint NOT NULL,
  "kind" text NOT NULL,
  "author_id" integer NOT NULL REFERENCES "users"("id"),
  "block_a" text,
  "block_b" text,
  "reason" text NOT NULL,
  "status" text DEFAULT 'open' NOT NULL,
  "answer" text,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_flags_proposal_id_idx" ON "deliberation_flags" ("proposal_id", "election_no");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_flags_author_id_idx" ON "deliberation_flags" ("author_id");
--> statement-breakpoint

-- Everything that happened, in order. Written in the transaction that made it happen; rows are only added.
CREATE TABLE IF NOT EXISTS "deliberation_events" (
  "id" bigserial PRIMARY KEY,
  "proposal_id" integer NOT NULL REFERENCES "deliberations"("proposal_id") ON DELETE CASCADE,
  "type" text NOT NULL,
  "actor_id" integer REFERENCES "users"("id"),
  "item_id" integer REFERENCES "deliberation_items"("id") ON DELETE SET NULL,
  "block_id" integer REFERENCES "deliberation_blocks"("id") ON DELETE SET NULL,
  "data" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_events_proposal_id_idx" ON "deliberation_events" ("proposal_id", "id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_events_actor_id_idx" ON "deliberation_events" ("actor_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_events_item_id_idx" ON "deliberation_events" ("item_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "deliberation_events_block_id_idx" ON "deliberation_events" ("block_id");
--> statement-breakpoint

-- ─── More than one anonymous election per proposal ───────────────────────

ALTER TABLE "blind_sig_keys" ADD COLUMN IF NOT EXISTS "round" smallint DEFAULT 1 NOT NULL;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'blind_sig_keys'::regclass AND c.contype = 'p' AND a.attname = 'round'
  ) THEN
    ALTER TABLE "blind_sig_keys" DROP CONSTRAINT "blind_sig_keys_pkey";
    ALTER TABLE "blind_sig_keys" ADD CONSTRAINT "blind_sig_keys_pkey" PRIMARY KEY ("proposal_id", "round");
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "blind_sig_issuance" ADD COLUMN IF NOT EXISTS "round" smallint DEFAULT 1 NOT NULL;
--> statement-breakpoint
-- Both rules keep their names (the server checks for them when it starts).
-- drizzle runs a migration in one transaction, so there is no moment without them.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'blind_sig_issuance_unique' AND indexdef LIKE '%round%') THEN
    DROP INDEX IF EXISTS "blind_sig_issuance_unique";
    CREATE UNIQUE INDEX "blind_sig_issuance_unique" ON "blind_sig_issuance" ("proposal_id", "round", "user_id");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'proposal_votes_token_unique' AND indexdef LIKE '%superseded_by_id%') THEN
    DROP INDEX IF EXISTS "proposal_votes_token_unique";
    CREATE UNIQUE INDEX "proposal_votes_token_unique" ON "proposal_votes" ("proposal_id", "vote_token")
      WHERE "vote_token" IS NOT NULL AND "superseded_by_id" IS NULL;
  END IF;
  -- Where ballots are cast by a role of their own, let it mark the ballot a new one replaces, and nothing else.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mazi_vote') THEN
    GRANT UPDATE ("superseded_by_id") ON "proposal_votes" TO mazi_vote;
  END IF;
END $$;
--> statement-breakpoint
-- Migration 0004 allowed only yes / no / abstain, and no later one lifted it:
-- on a database built from the migrations, every ballot with options of its
-- own (counter-proposals, elections, polls, statutes voted by article) was
-- refused. The application knows which choices a ballot takes; the database
-- keeps the shape.
ALTER TABLE "proposal_votes" DROP CONSTRAINT IF EXISTS "proposal_votes_choice_check";
--> statement-breakpoint
ALTER TABLE "proposal_votes" ADD CONSTRAINT "proposal_votes_choice_check"
  CHECK ("choice" ~ '^[a-z0-9_]+$' AND char_length("choice") <= 20000) NOT VALID;
