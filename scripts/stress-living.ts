/**
 * Stress test of a living text, over HTTP, against real servers and Postgres.
 *
 *   npm run build
 *   DATABASE_URL=postgresql://…/mazi_stress npx tsx scripts/stress-living.ts
 *
 * It starts two server processes on one database, fills a community, and then:
 *   1. many members write at the same moment, and nothing accepted is lost;
 *   2. many members read, and it prints how long they wait;
 *   3. a step ends while everyone is asking, and it ends once;
 *   4. everyone votes at the same moment, with repeated, second and forged
 *      requests in between, and one server is killed in the middle;
 *   5. the count is compared with one made here from what each member chose.
 *
 * It only runs on a database whose name ends in `_stress`, and it empties it.
 * MEMBERS, VOTERS, CLIENTS and SECONDS change the size.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import pg from 'pg';
import { blind, unblind, bytesToBase64, type PublicKey } from '../shared/blind-sig';
import { ballotSizes, countBallots, decideChanges, decideFinal, encodeBallot, type Answer, type ChangeBallot, type FinalBallot } from '../shared/living';

const url = process.env.DATABASE_URL ?? '';
if (!/_stress$/.test(new URL(url || 'postgresql://x/x').pathname)) { console.error('DATABASE_URL must name a database that ends in _stress.'); process.exit(1); }
const size = (name: string, otherwise: number) => Number(process.env[name] ?? otherwise);
const MEMBERS = size('MEMBERS', 2000), VOTERS = size('VOTERS', 300), CLIENTS = size('CLIENTS', 100), SECONDS = size('SECONDS', 8), ARTICLES = size('ARTICLES', 80);
const PORTS = [5071, 5072];
const SECRET = 'stress-session-secret', MASTER = Buffer.alloc(32, 9).toString('hex');
const db = new pg.Pool({ connectionString: url, max: 6 });
const one = async (q: string, v: unknown[] = []): Promise<any> => (await db.query(q, v)).rows[0];
const all = async (q: string, v: unknown[] = []): Promise<any[]> => (await db.query(q, v)).rows;
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];

let failures = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => { if (!ok) failures++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok && detail === '' ? '' : ` ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`}`); };

// ── servers ──────────────────────────────────────────────────────────────
const servers = new Map<number, ChildProcess>();
const logs: string[] = [];
async function start(port: number) {
  const p = spawn('node', ['dist/index.js'], { env: { ...process.env, NODE_ENV: 'production', PORT: String(port), SESSION_SECRET: SECRET, SIGNING_MASTER_KEY: MASTER, VOTING_BACKEND: 'hash-chain', APP_PUBLIC_URL: `http://localhost:${port}` }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout!.on('data', (d) => logs.push(String(d))); p.stderr!.on('data', (d) => logs.push(String(d)));
  servers.set(port, p);
  for (let i = 0; i < 80; i++) { if (await fetch(`http://localhost:${port}/health`).then((r) => r.ok, () => false)) return; await sleep(150); }
  throw new Error(`server ${port} did not start:\n${logs.join('').slice(-2000)}`);
}
const stop = () => { for (const p of servers.values()) p.kill('SIGKILL'); };
process.on('exit', stop);

// ── members and requests ─────────────────────────────────────────────────
const cookies = new Map<number, string>();
async function signIn(ids: number[]) {
  const expire = new Date(Date.now() + 86_400_000);
  const rows = ids.map((id) => {
    const sid = randomUUID();
    cookies.set(id, `connect.sid=${encodeURIComponent(`s:${sid}.${createHmac('sha256', SECRET).update(sid).digest('base64').replace(/=+$/, '')}`)}; mazi_csrf=${'a'.repeat(64)}`);
    return { sid, sess: { cookie: { originalMaxAge: 86_400_000, expires: expire, httpOnly: true, path: '/' }, passport: { user: id } } };
  });
  await db.query(`INSERT INTO user_sessions (sid, sess, expire) SELECT r.sid, r.sess, $2 FROM jsonb_to_recordset($1::jsonb) r(sid text, sess json)`, [JSON.stringify(rows), expire]);
}
type Reply = { status: number; body: any; ms: number };
const waits = new Map<string, number[]>();
const answers = new Map<string, number>();
let tell = true;
async function call(user: number | null, method: string, path: string, body?: unknown, label = path, port = pick([...servers.keys()])): Promise<Reply> {
  const t0 = performance.now();
  const r = await fetch(`http://localhost:${port}${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.${(user ?? 0) >> 16 & 255}.${(user ?? 0) >> 8 & 255}.${(user ?? 0) & 255}`, ...(user ? { cookie: cookies.get(user)!, 'x-csrf-token': 'a'.repeat(64) } : {}) },
  });
  const text = await r.text();
  const ms = performance.now() - t0;
  if (tell) { waits.set(label, [...(waits.get(label) ?? []), ms]); answers.set(`${label} ${r.status}`, (answers.get(`${label} ${r.status}`) ?? 0) + 1); }
  let parsed: any = text; try { parsed = JSON.parse(text); } catch { /* a page */ }
  return { status: r.status, body: parsed, ms };
}
/** Runs `job` for every x, `width` at a time. */
async function each<T, R>(xs: readonly T[], width: number, job: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = []; let next = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (next < xs.length) { const i = next++; out[i] = await job(xs[i], i); } }));
  return out;
}
function report(title: string, seconds: number) {
  const n = [...waits.values()].reduce((a, w) => a + w.length, 0);
  console.log(`\n${title}: ${n} requests in ${seconds.toFixed(1)} s = ${Math.round(n / seconds)} a second`);
  for (const [label, w] of [...waits].sort()) {
    w.sort((a, b) => a - b); const at = (p: number) => Math.round(w[Math.min(w.length - 1, Math.floor(w.length * p))]);
    console.log(`  ${label.padEnd(26)} n ${String(w.length).padStart(5)}  half ${at(0.5)} ms  95% ${at(0.95)} ms  99% ${at(0.99)} ms  | ${[...answers].filter(([k]) => k.startsWith(`${label} `)).map(([k, v]) => `${k.slice(label.length + 1)}×${v}`).join(' ')}`);
  }
  const bad = [...answers].filter(([k]) => / 5\d\d$/.test(k));
  check(`${title}: no server errors`, bad.length === 0, bad.length ? bad : '');
  waits.clear(); answers.clear();
}

// ── filling the database ─────────────────────────────────────────────────
const SENTENCES = ['Η Γενική Συνέλευση αποτελείται από όλα τα μέλη και είναι το ανώτατο όργανο.', 'Συγκαλείται τακτικά κάθε 30 ημέρες με φυσική παρουσία των μελών.', 'Κάθε μέλος προσφέρει δύο ώρες εργασίας τον μήνα.', 'Οι αποφάσεις δημοσιεύονται μέσα σε πέντε ημέρες.', 'Δαπάνη πάνω από 500 ευρώ εγκρίνεται από τη συνέλευση.', 'Βρίσκεται σε απαρτία όταν παρίσταται το 1/2 των μελών.'];
const text = Array.from({ length: ARTICLES }, (_, a) => [`Άρθρο ${a + 1} - Θέμα ${a + 1}`, ...Array.from({ length: 4 }, (_, p) => `${p + 1}. ${pick(SENTENCES)} ${pick(SENTENCES)} (${a + 1}.${p + 1})`)].join('\n')).join('\n');

/** Moves everything about a text into the past, as if that much time had gone by. */
async function timePasses(id: number, days: number) {
  const columns = await all(`SELECT table_name t, string_agg(format('%I = %I - $2::interval', column_name, column_name), ', ') s FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type LIKE 'timestamp%' AND (table_name = 'deliberations' OR table_name LIKE 'deliberation\\_%')
      AND table_name IN (SELECT table_name FROM information_schema.columns WHERE column_name = 'proposal_id') GROUP BY 1`);
  const c = await db.connect();
  try {
    await c.query('BEGIN'); await c.query('SELECT 1 FROM deliberations WHERE proposal_id = $1 FOR UPDATE', [id]);
    for (const { t, s } of columns) await c.query(`UPDATE ${t} SET ${s} WHERE proposal_id = $1`, [id, `${days} days`]);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}
const settled = (id: number, user: number) => call(user, 'GET', `/api/deliberations/${id}`).then((r) => r.body as any);

async function main() {
  const began = performance.now();
  await db.query('TRUNCATE users, communities, proposals RESTART IDENTITY CASCADE');
  await Promise.all(PORTS.map(start));
  // The table of sessions is made by the first signed request to a server.
  const stranger = `connect.sid=${encodeURIComponent(`s:none.${createHmac('sha256', SECRET).update('none').digest('base64').replace(/=+$/, '')}`)}`;
  const first = await Promise.all(PORTS.flatMap((p) => [1, 2, 3].map(() => fetch(`http://localhost:${p}/api/user`, { headers: { cookie: stranger } }).then((r) => r.status))));
  check('two servers start together on an empty database', first.every((x) => x < 500), first.join(' '));
  await db.query('DELETE FROM user_sessions');
  await db.query(`INSERT INTO users (username, name, email, requires_consent) SELECT 'm' || i, 'Μέλος ' || i, 'm' || i || '@example.invalid', false FROM generate_series(1, $1::int) i`, [MEMBERS + 1]);
  const ids: number[] = (await all('SELECT id FROM users ORDER BY id')).map((r) => r.id);
  const outsider = ids.pop()!;
  const { id: communityId } = await one(`INSERT INTO communities (name, creator_id, admin_ids) VALUES ('Stress', $1, jsonb_build_array($1::int)) RETURNING id`, [ids[0]]);
  await db.query(`INSERT INTO community_members (community_id, user_id, joined_at) SELECT $1, u, '2020-01-01' FROM unnest($2::int[]) u`, [communityId, ids]);
  await db.query(`INSERT INTO proposals (community_id, author_id, question, solution, status, track) SELECT $1, $2, 'Παλιότερη πρόταση ' || i, repeat($3, 40), CASE WHEN i % 3 = 0 THEN 'decided' ELSE 'community_signal' END, 'deliberation' FROM generate_series(1, 200) i`, [communityId, ids[0], `${SENTENCES.join(' ')} `]);
  await signIn([...ids, outsider]);
  tell = false;
  const made = await call(ids[0], 'POST', `/api/communities/${communityId}/proposals`, { question: 'Μεγάλο καταστατικό', solution: text, kind: 'statute', track: 'living' });
  const id: number = made.body.id;
  const opened = await call(ids[0], 'POST', `/api/proposals/${id}/submit`, {});
  if (opened.status >= 300) throw new Error(`could not publish: ${JSON.stringify([made.status, opened])}`);
  const at = (rest: string) => `/api/deliberations/${id}${rest}`;
  const start0 = await settled(id, ids[0]);
  const paragraphs = start0.blocks.filter((b: any) => b.kind === 'text');
  console.log(`${MEMBERS} members, ${paragraphs.length} paragraphs, ${Math.round(text.length / 1000)} thousand characters; ready in ${((performance.now() - began) / 1000).toFixed(1)} s`);
  tell = true;

  // ── 1. everyone writes ─────────────────────────────────────────────────
  const said = { comments: new Set<number>(), items: new Set<number>(), support: new Map<string, boolean>(), opinion: new Map<string, string>() };
  const live: { id: number; type: string; author: number }[] = [];
  const hot = paragraphs.slice(0, 12);
  let until = performance.now() + SECONDS * 1000;
  let t0 = performance.now();
  const readers = Array.from({ length: CLIENTS / 5 }, async () => { while (performance.now() < until) { await call(pick(ids), 'GET', '/api/activity-feed?scope=mine&stage=active&limit=8', undefined, 'feed meanwhile'); await call(pick(ids), 'GET', at(''), undefined, 'page meanwhile'); await sleep(100); } });
  await Promise.all(Array.from({ length: CLIENTS }, async (_, k) => {
    const mine = ids.filter((_, i) => i % CLIENTS === k);
    for (let n = 0; performance.now() < until; n++) {
      const user = pick(mine), dice = Math.random(), target = live.length ? pick(live.slice(-60)) : undefined;
      if (dice < 0.1 || !target) {
        const b = pick<any>(hot);
        const r = await call(user, 'POST', at('/improvements'), { blockId: b.id, text: `${b.text} Προσθήκη ${k}-${n}.`, baseRev: b.rev, body: 'Για να είναι σαφές.', path: Math.random() < 0.5 ? 'fast' : 'vote' }, 'improve');
        if (r.status === 200) { said.items.add(r.body.id); live.push({ id: r.body.id, type: 'improvement', author: user }); }
      } else if (dice < 0.6) {
        const improvement = pick(live.filter((x) => x.type === 'improvement').slice(-12));
        const on = Math.random() < 0.9;
        const r = await call(user, 'POST', at(`/items/${improvement.id}/support`), { on }, 'support');
        if (r.status === 200) said.support.set(`${improvement.id}:${user}`, on);
      } else if (dice < 0.8) {
        const r = await call(user, 'POST', at('/comments'), { itemId: target.id, body: `Σκέψη ${k}-${n}` }, 'comment');
        if (r.status === 200) said.comments.add(r.body.id);
      } else if (dice < 0.9) {
        const stance = pick(['pos', 'neu', 'neg']);
        const r = await call(user, 'POST', at(`/items/${target.id}/opinion`), { stance, reason: '' }, 'opinion');
        if (r.status === 200) said.opinion.set(`${target.id}:${user}`, stance);
      } else if (dice < 0.96) {
        const r = await call(user, 'POST', at('/questions'), { targetId: target.id, body: 'Τι σημαίνει αυτό;' }, 'ask');
        if (r.status === 200) said.items.add(r.body.id);
      } else {
        const r = await call(user, 'POST', at('/objections'), { targetId: pick(live.filter((x) => x.type === 'improvement')).id, title: 'Δεν φτάνει', body: '', issues: ['Αποκλείει όσους δουλεύουν'] }, 'object');
        if (r.status === 200) said.items.add(r.body.id);
      }
    }
  }));
  await Promise.all(readers);
  report(`1. ${CLIENTS} members writing at once`, (performance.now() - t0) / 1000);

  const missing = async (q: string, want: Iterable<unknown>) => { const have = new Set((await all(q, [id])).map((r) => String(r.k))); return [...want].filter((k) => !have.has(String(k))).length; };
  check('every accepted comment is there', await missing('SELECT id k FROM deliberation_comments WHERE proposal_id = $1', said.comments) === 0, `${said.comments.size}`);
  check('every accepted improvement, objection and question is there', await missing('SELECT id k FROM deliberation_items WHERE proposal_id = $1', said.items) === 0, `${said.items.size}`);
  const supports = new Set((await all('SELECT s.item_id, s.user_id FROM deliberation_supports s JOIN deliberation_items i ON i.id = s.item_id WHERE i.proposal_id = $1', [id])).map((r) => `${r.item_id}:${r.user_id}`));
  // A support stays recorded when its improvement enters the text; the last word of each member must be what is stored.
  check('each support is what the member said last', [...said.support].filter(([k, on]) => supports.has(k) !== on).length === 0, `${said.support.size}`);
  const off = await one(`SELECT count(*)::int n FROM deliberation_items i WHERE proposal_id = $1 AND type = 'improvement' AND merged_at IS NULL AND withdrawn_at IS NULL
    AND support_count <> (SELECT count(*) FROM deliberation_supports s WHERE s.item_id = i.id AND s.rev = i.rev AND s.user_id NOT IN (i.author_id, i.owner_id))`, [id]);
  const offPlain = await one(`SELECT count(*)::int n FROM deliberation_items i WHERE proposal_id = $1 AND type = 'improvement' AND merged_at IS NULL AND withdrawn_at IS NULL
    AND support_count <> (SELECT count(*) FROM deliberation_supports s WHERE s.item_id = i.id AND s.rev = i.rev)`, [id]);
  check('the counters equal the rows', Math.min(off.n, offPlain.n) === 0, off.n || offPlain.n ? [off.n, offPlain.n] : '');
  const codes = await all(`SELECT type, count(*)::int n, count(DISTINCT code)::int d FROM deliberation_items WHERE proposal_id = $1 GROUP BY 1`, [id]);
  check('every code is given once', codes.every((c) => c.n === c.d), codes.map((c) => `${c.type} ${c.n}`).join(', '));
  const refs = await one(`SELECT count(*)::int n FROM deliberation_items i WHERE proposal_id = $1 AND comment_count <> (SELECT count(*) FROM deliberation_comments c WHERE c.item_id = i.id AND c.withdrawn_at IS NULL)`, [id]);
  check('comment counters equal the comments', refs.n === 0, refs.n || '');

  // Members gather behind a few improvements: six for the fast path, and six for the ballot with a rival each.
  waits.clear(); answers.clear();
  const rules = start0.rules, quiet = paragraphs.slice(20, 32);
  const chosen: { id: number; path: string }[] = [];
  for (const [i, b] of quiet.entries()) {
    const path = i < 6 ? 'fast' : 'vote';
    for (const word of path === 'fast' ? ['πρώτη'] : ['πρώτη', 'δεύτερη']) {
      const r = await call(ids[100 + chosen.length], 'POST', at('/improvements'), { blockId: b.id, text: b.text.replace('μέλ', `${word} μέλ`) + ` (${word})`, baseRev: b.rev, body: 'Για να ξεχωρίζει.', path }, 'improve');
      chosen.push({ id: r.body.id, path });
    }
  }
  const crowd = chosen.flatMap((c, k) => ids.slice(150 + k, 150 + k + (c.path === 'fast' ? rules.limits.fast : rules.limits.ballot)).map((user) => ({ user, c })));
  t0 = performance.now();
  const gathered = await each(crowd.sort(() => Math.random() - 0.5), CLIENTS, ({ user, c }) => call(user, 'POST', at(`/items/${c.id}/support`), { on: true }, 'support'));
  report(`   ${crowd.length} supports for ${chosen.length} improvements`, (performance.now() - t0) / 1000);
  check('all of them are accepted', gathered.every((r) => r.status === 200), gathered.find((r) => r.status !== 200)?.body ?? '');
  const reached = await all('SELECT path, support_count n, window_ends_at w FROM deliberation_items WHERE id = ANY($1::int[])', [chosen.map((c) => c.id)]);
  check('the limit is reached exactly, once', reached.every((r) => (r.path === 'fast' ? r.n === rules.limits.fast && r.w : r.n === rules.limits.ballot)), reached.map((r) => r.n).join(' '));
  await timePasses(id, rules.windowDays + 0.001);
  await each(Array.from({ length: 60 }), 60, () => call(pick(ids), 'GET', at(''), undefined, 'page as they enter'));
  const entered = await one('SELECT count(*)::int n FROM deliberation_items WHERE id = ANY($1::int[]) AND merged_at IS NOT NULL', [chosen.filter((c) => c.path === 'fast').map((c) => c.id)]);
  check('all six entered the text', entered.n === 6, `${entered.n}`);

  // ── 2. everyone reads ──────────────────────────────────────────────────
  const bytes = JSON.stringify(await settled(id, ids[5])).length; waits.clear(); answers.clear();
  until = performance.now() + SECONDS * 1000; t0 = performance.now();
  await Promise.all(Array.from({ length: CLIENTS / 2 }, async () => {
    while (performance.now() < until) {
      const user = pick(ids), dice = Math.random();
      if (dice < 0.6) await call(user, 'GET', at(''), undefined, 'the page');
      else if (dice < 0.75) await call(user, 'GET', at(`/items/${pick(live).id}`), undefined, 'one improvement');
      else if (dice < 0.85) await call(user, 'GET', at(`/sections/${pick<any>(hot).id}`), undefined, 'one section');
      else if (dice < 0.9) await call(user, 'GET', '/api/activity-feed?scope=mine&stage=active&limit=8', undefined, 'feed');
      else if (dice < 0.95) await call(user, 'GET', `/api/communities/${communityId}/summary`, undefined, 'community');
      else await call(user, 'GET', '/api/proposals', undefined, 'all proposals');
    }
  }));
  report(`2. ${CLIENTS / 2} members reading at once (the page is ${Math.round(bytes / 1000)} kB before compression)`, (performance.now() - t0) / 1000);

  // ── 3. steps end while everyone asks ───────────────────────────────────
  for (const days of [rules.openDays - rules.windowDays, rules.tidyDays, rules.quietDays, rules.previewDays]) {
    await timePasses(id, days + 0.001);
    await each(Array.from({ length: 80 }), 80, (_, i) => (i % 4 ? call(pick(ids), 'GET', at(''), undefined, 'page as the step ends') : call(pick(ids), 'POST', at('/comments'), { blockId: hot[0].id, body: 'Την ώρα της αλλαγής' }, 'comment as it ends')));
  }
  report('3. four steps ending under 80 requests each', 1);
  const steps = await all(`SELECT data->>'step' s, count(*)::int n FROM deliberation_events WHERE proposal_id = $1 AND type = 'step' GROUP BY 1 ORDER BY 1`, [id]);
  check('each step began once', steps.every((s) => s.n === 1) && steps.map((s) => s.s).join() === '3,4,5,6', steps.map((s) => `${s.s}×${s.n}`).join(' '));
  let now = await settled(id, ids[0]);
  const versions = await all('SELECT major, minor, text_hash FROM deliberation_versions WHERE proposal_id = $1 ORDER BY 1, 2', [id]);
  check('versions are numbered without a gap', versions.every((v, i) => v.minor === i), `v${now.version.major}.${now.version.minor}`);
  const hashes = await each(versions, 4, async (v) => createHash('sha256').update((await call(ids[1], 'GET', at(`/text/${v.major}.${v.minor}`))).body.text, 'utf8').digest('hex') === v.text_hash);
  check('every version gives back its own text', hashes.every(Boolean), `${hashes.length}`);
  waits.clear(); answers.clear();

  // ── 4. everyone votes ──────────────────────────────────────────────────
  async function election(kill: boolean) {
    now = await settled(id, ids[0]);
    const e = now.elections[now.elections.length - 1];
    const no: number = e.no, sizes = ballotSizes(e.ballot.questions), place = at(`/elections/${no}`);
    const key: PublicKey = (await call(ids[0], 'GET', `${place}/blind-key`)).body;
    const voters = [...ids].sort(() => Math.random() - 0.5).slice(0, VOTERS);
    // Each voter ranks some of the options, in an order of their own, or takes no position.
    const answer = (n: number): Answer => { const order = [...Array(n).keys()].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * n)); return Array.from({ length: n }, (_, i) => order.indexOf(i) + 1); };
    const random = () => encodeBallot(no, sizes, sizes.map((n) => (Math.random() < 0.1 ? null : answer(n))));
    let mark = performance.now();
    const papers = await each(voters, 4, async (user) => ({ user, b: await blind(key, Date.now()) }));
    console.log(`\n${VOTERS} ballots prepared on the members' side in ${((performance.now() - mark) / 1000).toFixed(1)} s`);
    waits.clear(); answers.clear();

    mark = performance.now();
    const signed = await each(papers, 60, async (p, i) => {
      const ask = () => call(p.user, 'POST', `${place}/blind-sign`, { blindedToken: p.b.blinded }, 'sign');
      // One in five taps twice or loses the answer and asks again.
      const replies = i % 5 ? [await ask()] : await Promise.all([ask(), ask(), ask()]);
      return { ...p, replies };
    });
    report(`4. ${VOTERS} members asking for a signature (election ${no})`, (performance.now() - mark) / 1000);
    check('a repeated request gets the same signature', signed.every((s) => s.replies.every((r) => r.status === 200 && r.body.signature === s.replies[0].body.signature)));
    const cheat = await each(voters.slice(0, 40), 40, async (user) => call(user, 'POST', `${place}/blind-sign`, { blindedToken: (await blind(key, Date.now())).blinded }, 'second signature'));
    check('nobody gets a second signature', cheat.every((r) => r.status === 409));
    check('someone outside the community gets none', (await call(outsider, 'POST', `${place}/blind-sign`, { blindedToken: papers[0].b.blinded }, 'outsider')).status === 403);
    const ballots = await each(signed, 4, async (s) => ({ token: bytesToBase64(s.b.token), preparedMsg: bytesToBase64(s.b.preparedMsg), signature: await unblind(s.replies[0].body.signature, s.b.token, s.b.preparedMsg, s.b.blindingFactor, key) }));
    waits.clear(); answers.clear();

    mark = performance.now();
    const final: string[] = [];
    let killed = false, retried = 0;
    await each(ballots, 60, async (b, i) => {
      const rounds = i % 6 === 0 ? 2 : 1;
      for (let r = 0; r < rounds; r++) {
        const choice = random();
        if (kill && !killed && i > ballots.length / 2) { killed = true; servers.get(PORTS[1])!.kill('SIGKILL'); servers.delete(PORTS[1]); }
        // As the app does: keep the ballot and send it again until an answer says it was counted.
        for (let tries = 0; ; tries++) {
          const sent = await call(null, 'POST', `${place}/anonymous-vote`, { ...b, choice }, 'cast').catch(() => null);
          if (sent?.status === 201) { final[i] = choice; break; }
          if (sent || tries > 100) { check('a ballot is accepted', false, sent ?? 'no answer'); break; }
          retried++; await sleep(30);
        }
      }
    });
    report(`   the same members casting${kill ? ', one server killed half way' : ''}`, (performance.now() - mark) / 1000);
    if (kill) { check('members reached the other server', retried > 0, `${retried} sent again`); await start(PORTS[1]); }
    const forged = await each(ballots.slice(0, 20), 20, (b, i) => call(null, 'POST', `${place}/anonymous-vote`, { ...b, token: bytesToBase64(randomBytes(40)), choice: final[i] }, 'forged'));
    check('a forged ballot is refused', forged.every((r) => r.status === 400));
    const stored = await one(`SELECT count(*)::int n FROM proposal_votes WHERE proposal_id = $1 AND choice LIKE $2`, [id, `e${no}\\_%`]);
    const ledger = await one(`SELECT count(*)::int n FROM blind_sig_issuance WHERE proposal_id = $1 AND round = $2`, [id, no]);
    console.log(`     rows in the chain ${stored.n}, signatures given ${ledger.n}`);
    check('one signature for each member', ledger.n === VOTERS);
    const cast = (await settled(id, ids[0])).elections[now.elections.length - 1].cast;
    check('the page counts each member once', cast === VOTERS, `${cast}`);

    // The vote ends while ballots are still being sent.
    await timePasses(id, (new Date(e.closesAt).getTime() - Date.now()) / 86_400_000 + 0.001);
    waits.clear(); answers.clear();
    const late = await each(ballots.slice(0, 60), 60, (b) => call(null, 'POST', `${place}/anonymous-vote`, { ...b, choice: random() }, 'late'));
    check('a ballot after the end is refused', late.every((r) => r.status === 409));
    const after = await settled(id, ids[0]);
    const closed = after.elections.find((x: any) => x.no === no);
    const counts: Record<string, number> = {}; for (const c of final) counts[c] = (counts[c] ?? 0) + 1;
    const own = countBallots(no, sizes, counts);
    check('all ballots are counted, none twice', closed.result?.ballots === VOTERS && own.invalid === 0, `${closed.result?.ballots}`);
    return { e, own, closed, after };
  }

  const change = await election(true);
  const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
  check('every pair count is the one made here', isDeepStrictEqual(change.closed.result.questions, plain(change.own.questions)), `${change.e.ballot.questions.length} questions`);
  check('the winners are the ones decided here', isDeepStrictEqual(change.closed.result.change, plain(decideChanges(change.e.ballot as ChangeBallot, change.own.questions, rules.minAnswers))));

  // ── 5. new text, final vote, certification ─────────────────────────────
  now = change.after;
  for (let guard = 0; now.step === 7 && guard < 6; guard++) {
    for (const c of now.review?.checks.filter((c: any) => !c.doneAt && !c.replacedAt) ?? []) await call(c.userId, 'POST', at('/verdict'), { verdict: 'ok' }, 'verdict');
    await timePasses(id, rules.verifyDays + 0.01); now = await settled(id, ids[0]);
  }
  check('the final vote opened', now.step === 8, `step ${now.step + 1}`);
  if (now.step === 8) {
    const last = await election(false);
    const mine = decideFinal(last.e.ballot as FinalBallot, last.own, { eligible: last.e.eligible, quorumPct: rules.quorumPct, majority: rules.majority, majorityFirst: rules.majorityFirst });
    check('the ballot box holds', last.closed.result.box?.ok === true, last.closed.result.box);
    check('the final result is the one decided here', isDeepStrictEqual(last.closed.result.final, plain(mine)), `${mine.first} first, in force: ${mine.adopted}`);
  }
  const chain = await (await import('../server/voting/vote-chain')).verifyChain(id);
  check('the chain of ballots is whole', chain.ok, chain.ok ? `${chain.total} rows` : chain.firstBreakAt);
  const waiting = await one(`SELECT count(*) FILTER (WHERE status = 'failed')::int failed, count(*)::int n FROM jobs`);
  check('no background job failed', waiting.failed === 0, `${waiting.n} jobs`);
  const errors = logs.join('').split('\n').filter((l) => /\] ?error/i.test(l.replace(/\u001b\[\d+m/g, '')));
  check('the servers logged no errors', errors.length === 0, errors.slice(0, 3));
  console.log(`\n${failures ? `${failures} FAILED` : 'ALL OK'} in ${((performance.now() - began) / 1000).toFixed(0)} s`);
  process.exitCode = failures ? 1 : 0;
}
main().catch((e) => { console.error(e); console.error(logs.join('').slice(-1500)); process.exitCode = 1; }).finally(async () => { stop(); await db.end(); process.exit(); });
