/** Prepares the database user of VOTE_DATABASE_URL: `npm run db:vote-role`, and docker-entrypoint.sh at every start. */
import 'dotenv/config';
import { prepareVoteRole } from './voting/vote-role';

const { DATABASE_URL, VOTE_DATABASE_URL } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL is required');
try {
  const { user, restricted } = await prepareVoteRole(DATABASE_URL, VOTE_DATABASE_URL);
  console.log(restricted
    ? `Anonymous ballots are cast by "${user}", which cannot read who the members are.`
    : `Anonymous ballots are cast by "${user}", with no separate user (VOTE_DATABASE_URL).`);
} catch (error) {
  console.error(`The voting database user could not be prepared: ${(error as Error).message}`);
  console.error('With it every anonymous ballot would be refused. Correct VOTE_DATABASE_URL, or remove it to cast ballots through DATABASE_URL.');
  process.exitCode = 1;
}
