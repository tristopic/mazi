-- 0077_session_table
--
-- The table of sign-ins was made by the first request that needed it. When two
-- servers started on an empty database, both tried and the one that lost
-- answered every request with an error. The shape is connect-pg-simple's, and
-- a database that has the table already keeps it.

CREATE TABLE IF NOT EXISTS "user_sessions" (
  "sid" varchar NOT NULL COLLATE "default" PRIMARY KEY,
  "sess" json NOT NULL,
  "expire" timestamp(6) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "user_sessions" ("expire");
