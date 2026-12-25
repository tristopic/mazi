/**
 * The database user that casts anonymous ballots.
 *
 * Ballots and the answers of the anonymous panel go through a connection of
 * their own (VOTE_DATABASE_URL, `voteDb`), whose user may touch the tables
 * below and cannot read who the members are. This is the one list of what it
 * may do: a query on `voteDb` that needs more is refused by PostgreSQL, and
 * tests/integration/vote-role.test.ts runs them all as that user.
 *
 * `prepareVoteRole` runs at every start, after the migrations: it makes the
 * user if there is none, gives it exactly these rights, and then signs in as
 * it to see that a ballot would be accepted.
 */
import pg from 'pg';

const VOTE_GRANTS: Record<string, string> = {
  proposal_votes: 'SELECT, INSERT, UPDATE (superseded_by_id)',
  panelists: 'SELECT, INSERT, UPDATE (last_active_at)',
  panel_profiles: 'SELECT, INSERT, UPDATE',
  module_assignments: 'SELECT, INSERT, UPDATE (item_ids)',
  survey_responses: 'SELECT, INSERT, UPDATE',
  survey_item_answers: 'SELECT, INSERT',
};
/** Any one of these next to a ballot could tell who cast it. */
const IDENTITY_TABLES = ['users', 'user_sessions', 'account_activity', 'user_consents', 'community_members', 'blind_sig_issuance', 'panel_enrollments'];

export interface VoteRole {
  /** The database user ballots are cast by. */
  user: string;
  /** False when it is the main user, or one that PostgreSQL does not restrict. */
  restricted: boolean;
}

export async function prepareVoteRole(databaseUrl: string, voteDatabaseUrl: string | undefined): Promise<VoteRole> {
  const main = new pg.Client({ connectionString: databaseUrl });
  await main.connect();
  try {
    const { rows: [{ owner }] } = await main.query('SELECT current_user AS owner');
    if (!voteDatabaseUrl) return { user: owner, restricted: false };
    const { user, password } = new pg.Client({ connectionString: voteDatabaseUrl });
    if (!user || user === owner) return { user: owner, restricted: false };

    const { rows: [known] } = await main.query(
      `SELECT rolsuper OR EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tableowner = rolname) AS unrestricted
       FROM pg_roles WHERE rolname = $1`, [user]);
    // Taking rights away from a user that owns the tables would break whatever else it does.
    if (!known?.unrestricted) await grant(main, user, password, !!known, voteDatabaseUrl);
    await check(voteDatabaseUrl);
    return { user, restricted: !known?.unrestricted };
  } finally {
    await main.end();
  }
}

async function grant(main: pg.Client, user: string, password: string | null | undefined, exists: boolean, voteDatabaseUrl: string): Promise<void> {
  const role = pg.escapeIdentifier(user);
  const secret = password ? `PASSWORD ${pg.escapeLiteral(password)}` : '';
  // A password that works is left alone.
  const newPassword = exists && secret && !(await signsIn(voteDatabaseUrl));
  await main.query('BEGIN');
  try {
    // Servers that start together take turns: PostgreSQL refuses two changes to one table's rights at once.
    await main.query("SELECT pg_advisory_xact_lock(hashtext('mazi.vote-role'))");
    const { rowCount } = await main.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [user]);
    if (!rowCount) await main.query(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE ${secret}`);
    else if (newPassword) await main.query(`ALTER ROLE ${role} LOGIN ${secret}`);

    await main.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${role}`);
    await main.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${role}`);
    await main.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await main.query(`GRANT EXECUTE ON FUNCTION public.lock_proposal_for_vote(integer), public.lock_proposal_for_vote(integer, integer) TO ${role}`);
    for (const [table, rights] of Object.entries(VOTE_GRANTS)) await main.query(`GRANT ${rights} ON public.${table} TO ${role}`);
    const { rows } = await main.query(
      `SELECT DISTINCT pg_get_serial_sequence(format('public.%I', table_name), column_name) AS name
       FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ANY ($1) AND column_default LIKE 'nextval(%'`,
      [Object.keys(VOTE_GRANTS)]);
    for (const { name } of rows) if (name) await main.query(`GRANT USAGE ON SEQUENCE ${name} TO ${role}`);
    await main.query('COMMIT');
  } catch (error) {
    await main.query('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function signsIn(url: string): Promise<boolean> {
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

/** Signs in as the voting user and does what a ballot does first. */
async function check(url: string): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('SELECT public.lock_proposal_for_vote(0), public.lock_proposal_for_vote(0, 0)');
    const { rows: [may] } = await client.query(
      `SELECT has_table_privilege('public.proposal_votes', 'INSERT') AS cast,
              ARRAY(SELECT t FROM unnest($1::text[]) t WHERE to_regclass('public.' || t) IS NOT NULL AND has_any_column_privilege('public.' || t, 'SELECT')) AS identity`, [IDENTITY_TABLES]);
    if (!may.cast) throw new Error('the voting user may not cast a ballot');
    if (may.identity.length) console.warn(`[vote-role] this user can also read ${may.identity.join(', ')}: use a user of its own for VOTE_DATABASE_URL`);
  } finally {
    await client.end();
  }
}
