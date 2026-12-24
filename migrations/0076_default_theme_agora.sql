-- 0076_default_theme_agora
--
-- New accounts start with the Agora look, the app's default since v4. The
-- accounts that exist keep what they have: 'navy' there may be a choice.

ALTER TABLE "users" ALTER COLUMN "theme" SET DEFAULT 'agora';
