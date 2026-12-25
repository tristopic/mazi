/**
 * Client-side anonymous voting glue.
 *
 * Wraps the four-step flow documented in
 * docs/compliance/04_ANONYMOUS_VOTING_DESIGN.md:
 *
 *   1. GET /api/proposals/:id/blind-key            → publicKey
 *   2. blind(publicKey) locally                    → { token, blindingFactor, blinded }
 *   3. POST /api/proposals/:id/blind-sign          → blindedSig
 *   4. unblind(blindedSig, blindingFactor)         → sig
 *   5. POST /api/proposals/:id/anonymous-vote      → receipt
 *   6. localStorage.set(receipt)                   so the voter can verify later
 *
 * The localStorage entry is the voter's only record of how they voted —
 * the server cannot tell. Clearing browser storage permanently loses the
 * choice (you can still confirm "did I vote" via the issuance ledger,
 * just not "how").
 */
import {
  blind,
  unblind,
  bytesToBase64,
  base64ToBytes,
  type PublicKey,
} from '@shared/blind-sig';
import { ApiError, api } from './api';
import { ballotOwner, isMine, ownedBy } from './ballot-owner';

// Classic ballots use 'yes' | 'no' | 'abstain'; option ballots use ids like
// 'final', 'counter_12', 'status_quo'. The blind-signature crypto is
// choice-agnostic — the server validates the choice against the proposal's
// actual option set when the ballot is cast.
export type AnonymousChoice = string;

export interface AnonymousReceipt {
  proposalId: number;
  /** Which election of a living text; absent for a proposal that votes once. */
  election?: number;
  /** Whose it is, on a device that more than one member uses. Never sent. */
  member?: number;
  token: string;       // base64 of the 40-byte token
  preparedMsg: string; // base64 of the prepared message (RFC 9474 Randomized)
  signature: string;   // base64 RSA-PSS signature
  publicKey: PublicKey;
  // No `choice`: a stored "how I voted" is exactly what a coercer or vote
  // buyer would ask to see. The receipt proves the ballot was counted
  // (rowHash → /verify), never what it chose.
  rowHash: string;     // server-returned chain row hash
  castAt: string;      // ISO timestamp from the server
  storedAt: string;    // when this receipt was saved client-side
}

const STORAGE_KEY = 'mazi_anon_receipts_v1';

/** A living text holds several elections, each with its own key, ballot and receipt. */
interface OfVote { proposalId: number; election?: number; member?: number }
const sameVote = (x: OfVote, proposalId: number, election?: number) => x.proposalId === proposalId && x.election === election;
/** …of the member who is signed in. */
const mine = (x: OfVote, proposalId: number, election?: number) => sameVote(x, proposalId, election) && isMine(x);
/** What `next` takes the place of: the same vote of the same member. */
const replacedBy = (next: OfVote) => (x: OfVote) => sameVote(x, next.proposalId, next.election) && ownedBy(x, next.member);
const place = (proposalId: number, election?: number) => (election === undefined ? `/api/proposals/${proposalId}` : `/api/deliberations/${proposalId}/elections/${election}`);

/** Load every receipt stored locally. */
export function loadReceipts(): AnonymousReceipt[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    // Receipts saved before the choice was dropped still carry it — strip
    // it and rewrite storage so it stops existing on this device.
    if (arr.some((r) => r && typeof r === 'object' && 'choice' in r)) {
      for (const r of arr) if (r && typeof r === 'object') delete r.choice;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(arr));
    }
    return arr;
  } catch {
    return [];
  }
}

/** Receipt for a specific proposal, if any. */
export function getReceipt(proposalId: number, election?: number): AnonymousReceipt | undefined {
  return loadReceipts().find(r => mine(r, proposalId, election));
}

/** The receipt of this very ballot, whoever is signed in. */
const receiptOf = (b: PendingBallot): AnonymousReceipt | undefined => loadReceipts().find((r) => r.token === b.token);

function saveReceipt(r: AnonymousReceipt): void {
  const replaced = replacedBy(r);
  const list = loadReceipts().filter(x => !replaced(x));
  list.push(r);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

// GDPR: minimum delay between token issuance and vote casting. This breaks
// timing correlation between the authenticated /blind-sign request (server
// knows user_id) and the unauthenticated /anonymous-vote request (server
// only sees the token). Without this delay, an operator could correlate the
// two requests by timestamp and defeat unlinkability.
// See docs/compliance/AUDIT_IDENTITY_VOTE_ANONYMITY.md §G2
// Overridable for local testing via VITE_VOTE_DECOUPLE_MS.
// 90 seconds (2026-09-16, was 30 minutes): the long delay lost about one in
// nine ballots to voters who never reopened the app before the vote closed.
// A short delay still breaks second-level pairing of the two requests while
// keeping the cast inside the session the voter is already in.
export const MIN_CAST_DELAY_MS = Number((import.meta as any).env?.VITE_VOTE_DECOUPLE_MS ?? 90 * 1000);
// Random jitter ADDED to the minimum delay. A fixed delay defeats itself:
// cast time would equal issuance + exactly 30:00, restoring the timing
// correlation the delay exists to break. With uniform jitter the cast time
// only reveals "issued somewhere in the last 90-180 seconds" — a window, not
// a point. Drawn with crypto randomness; overridable via VITE_VOTE_JITTER_MS.
export const CAST_JITTER_MS = Number((import.meta as any).env?.VITE_VOTE_JITTER_MS ?? MIN_CAST_DELAY_MS);

function drawJitterMs(): number {
  if (CAST_JITTER_MS <= 0) return 0;
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return Math.floor((buf[0] / 0x1_0000_0000) * CAST_JITTER_MS);
}

/**
 * A ballot that has been blind-signed but is not yet valid to cast (the
 * anonymity delay hasn't elapsed). Persisted so the vote survives page
 * reloads and can be cast automatically when it matures.
 */
export interface PendingBallot {
  proposalId: number;
  /** Which election of a living text; absent for a proposal that votes once. */
  election?: number;
  /** Whose it is, on a device that more than one member uses. Never sent. */
  member?: number;
  token: string;       // base64 of the 40-byte token
  preparedMsg: string; // base64 of the prepared message
  signature: string;   // base64 unblinded RSA-PSS signature
  publicKey: PublicKey;
  choice: AnonymousChoice;
  minCastTime: number; // when it becomes valid, epoch ms on this device's clock
  requestedAt: string;
  /** The member chose again on this device, so it takes the place of whatever its token cast before. */
  change?: boolean;
}

/**
 * How long a ballot still waits here, in ms. No wait is longer than the
 * longest one ever drawn: more than that means this device's clock was moved
 * back meanwhile. The server decides anyway whether the ballot is early.
 */
export function waitLeft(b: PendingBallot): number {
  const ms = b.minCastTime - Date.now();
  return ms > MIN_CAST_DELAY_MS + CAST_JITTER_MS + 1000 ? 0 : Math.max(0, ms);
}

const PENDING_KEY = 'mazi_pending_ballots_v1';

function loadPendingBallots(): PendingBallot[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export function getPendingBallot(proposalId: number, election?: number): PendingBallot | undefined {
  return loadPendingBallots().find(b => mine(b, proposalId, election));
}

function savePendingBallot(b: PendingBallot): void {
  const replaced = replacedBy(b);
  const list = loadPendingBallots().filter(x => !replaced(x));
  list.push(b);
  localStorage.setItem(PENDING_KEY, JSON.stringify(list));
}

export function clearPendingBallot(proposalId: number, election?: number, owner: { member?: number } = ballotOwner()): void {
  const cleared = replacedBy({ proposalId, election, ...owner });
  const list = loadPendingBallots().filter(x => !cleared(x));
  localStorage.setItem(PENDING_KEY, JSON.stringify(list));
}

/**
 * A ballot that was still waiting here when its vote closed. Kept so that the
 * member is told, instead of finding nothing.
 */
export interface UnsentBallot {
  proposalId: number;
  election?: number;
  member?: number;
  /** An earlier ballot of theirs is in the box and counts; only the change was late. */
  change: boolean;
}
const UNSENT_KEY = 'mazi_unsent_ballots_v1';
function loadUnsent(): UnsentBallot[] {
  try { const x = JSON.parse(localStorage.getItem(UNSENT_KEY) ?? '[]'); return Array.isArray(x) ? x : []; } catch { return []; }
}
export function getUnsentBallot(proposalId: number, election?: number): UnsentBallot | undefined {
  return loadUnsent().find((x) => mine(x, proposalId, election));
}

/** The vote closed with this ballot still here. The box is asked first: it may have arrived and only the answer been lost. */
async function voteClosed(b: PendingBallot): Promise<void> {
  const { proposalId, election, member, token, preparedMsg, signature, publicKey } = b;
  const had = receiptOf(b);
  let found: Awaited<ReturnType<typeof verifyReceipt>>;
  // Nobody to ask now: it stays here and the next try asks again.
  try { found = await verifyReceipt(proposalId, token); } catch { return; }
  const of = { proposalId, ...(election === undefined ? {} : { election }), ...(member === undefined ? {} : { member }) };
  if (found.found && !had) saveReceipt({ ...of, token, preparedMsg, signature, publicKey, rowHash: found.rowHash, castAt: found.castAt, storedAt: new Date().toISOString() });
  const arrived = found.found && (had ? found.rowHash !== had.rowHash : !b.change);
  if (!arrived) localStorage.setItem(UNSENT_KEY, JSON.stringify([...loadUnsent().filter((x) => !replacedBy(of)(x)), { ...of, change: found.found }]));
  clearPendingBallot(proposalId, election, b);
}

/**
 * A signature that was asked for and not answered yet. Kept until the answer
 * is safely stored: if the connection drops in between, the next try repeats
 * the same request and gets the same signature, instead of finding out that
 * this member's one signature was already given to nobody.
 */
interface SignRequest {
  proposalId: number;
  election?: number;
  member?: number;
  token: string; preparedMsg: string; blindingFactor: string; blinded: string;
  publicKey: PublicKey;
}
const ASKED_KEY = 'mazi_sign_requests_v1';
function loadRequests(): SignRequest[] {
  try { const x = JSON.parse(localStorage.getItem(ASKED_KEY) ?? '[]'); return Array.isArray(x) ? x : []; } catch { return []; }
}
function keepRequest(proposalId: number, election: number | undefined, r: SignRequest | null): void {
  const list = loadRequests().filter((x) => !mine(x, proposalId, election));
  if (r) list.push(r);
  localStorage.setItem(ASKED_KEY, JSON.stringify(list));
}

/**
 * Phase 1 of the anonymous vote: obtain a blind-signed ballot for the
 * chosen option and persist it locally. The ballot becomes valid to cast
 * after MIN_CAST_DELAY_MS (see castPendingBallot).
 */
export async function requestAnonymousBallot(
  proposalId: number,
  choice: AnonymousChoice,
  /** For a living text: its election, and how long that stays open. */
  of?: { election: number; opensFor: number },
): Promise<PendingBallot> {
  // 1. Fetch the public key.
  const keyResp = await api.get<PublicKey & { now?: number }>(`${place(proposalId, of?.election)}/blind-key`);
  const { now: serverNow, ...publicKey } = keyResp.data;

  // 2. Generate token + blinding factor + blinded value.
  // Close to the end of a vote the delay shrinks: a ballot that matures after
  // the count would not be a vote at all.
  const wait = Math.min(MIN_CAST_DELAY_MS + drawJitterMs(), of ? Math.max(0, of.opensFor) / 3 : Infinity);
  const minCastTime = Math.ceil(Date.now() + wait);
  // The server compares the time inside the token with its own clock, so that
  // one is written there; this device's may be hours off.
  const validFrom = Math.ceil((serverNow ?? Date.now()) + wait);
  let asked = loadRequests().find((x) => mine(x, proposalId, of?.election) && x.publicKey.n === publicKey.n);
  if (!asked) {
    const req = await blind(publicKey, validFrom);
    asked = {
      proposalId, ...(of ? { election: of.election } : {}), ...ballotOwner(), publicKey, blinded: req.blinded,
      token: bytesToBase64(req.token), preparedMsg: bytesToBase64(req.preparedMsg), blindingFactor: bytesToBase64(req.blindingFactor),
    };
    keepRequest(proposalId, of?.election, asked);
  }

  // 3. Get the server's blind signature.
  const bsResp = await api.post<{ signature: string; publicKey: PublicKey }>(
    `${place(proposalId, of?.election)}/blind-sign`,
    { blindedToken: asked.blinded },
  );

  // 4. Unblind to recover a valid RSA-PSS signature on the prepared message.
  // RFC 9474 Randomized variant: prepare() injects fresh entropy, so the
  // prepared message must be stored and reused for finalize + verification.
  const sig = await unblind(
    bsResp.data.signature,
    base64ToBytes(asked.token),
    base64ToBytes(asked.preparedMsg),
    base64ToBytes(asked.blindingFactor),
    bsResp.data.publicKey,
  );

  // Persist the pending ballot: it survives reloads and is cast (by
  // castPendingBallot) once the anonymity delay elapses.
  const pending: PendingBallot = {
    proposalId,
    ...(of ? { election: of.election } : {}),
    ...(asked.member === undefined ? {} : { member: asked.member }),
    token: asked.token,
    preparedMsg: asked.preparedMsg,
    signature: sig,
    publicKey: bsResp.data.publicKey,
    choice,
    minCastTime,
    requestedAt: new Date().toISOString(),
  };
  savePendingBallot(pending);
  keepRequest(proposalId, of?.election, null);
  return pending;
}

/**
 * Phase 2: cast a matured pending ballot (NO auth on this route —
 * server-side CSRF + auth are deliberately absent so the request cannot
 * be correlated with the voter's session).
 *
 * GDPR: credentials: 'omit' prevents the browser from sending session
 * cookies with the anonymous-vote request. Without this, the server
 * could correlate the vote to the voter's session via cookie-based
 * session ID, defeating the blind-signature unlinkability guarantee.
 * See docs/compliance/AUDIT_IDENTITY_VOTE_ANONYMITY.md §G5
 */
export function castPendingBallot(given: PendingBallot): Promise<AnonymousReceipt> {
  // One at a time for each token: the last ballot to arrive counts, so a
  // changed one must not overtake, or be overtaken by, the one before it.
  const before = sending.get(given.token);
  const turn = before ? before.then(() => send(given), () => send(given)) : send(given);
  sending.set(given.token, turn);
  const over = () => { if (sending.get(given.token) === turn) sending.delete(given.token); };
  turn.then(over, over);
  return turn;
}
const sending = new Map<string, Promise<AnonymousReceipt>>();

async function send(given: PendingBallot): Promise<AnonymousReceipt> {
  // As it is now and not as it was when the caller read it: the voter may have
  // changed it, or it may have left already.
  const pending = loadPendingBallots().find((x) => x.token === given.token);
  if (!pending) {
    const receipt = receiptOf(given);
    if (receipt) return receipt;
    throw new Error('This ballot has already left this device');
  }
  const { proposalId, election, choice } = pending;
  // One that was not changed here must not replace a newer one cast with the
  // same token from the device it was moved to.
  const first = election !== undefined && !pending.change && !receiptOf(pending);
  const voteResp = await fetch(`${place(proposalId, election)}/anonymous-vote`, {
    method: 'POST',
    // ngrok-skip-browser-warning: a cookieless request through an ngrok
    // tunnel otherwise gets the HTML warning interstitial (the bypass
    // cookie is stripped along with the session). Harmless elsewhere.
    headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': '1' },
    body: JSON.stringify({ token: pending.token, preparedMsg: pending.preparedMsg, signature: pending.signature, choice, ...(first ? { first } : {}) }),
    credentials: 'omit', // GDPR: no session cookies on anonymous vote path
  });
  if (!voteResp.ok) {
    let message = `vote failed (${voteResp.status})`;
    let minCastTime: number | undefined;
    let code: string | undefined;
    try {
      const j = await voteResp.json();
      if (typeof j?.message === 'string') message = j.message;
      if (typeof j?.minCastTime === 'number') minCastTime = j.minCastTime;
      if (typeof j?.code === 'string') code = j.code;
    } catch { /* keep default */ }
    // Not yet valid: keep the pending ballot so the caller can retry later.
    if (minCastTime && Date.now() < minCastTime) {
      const waitSec = Math.ceil((minCastTime - Date.now()) / 1000);
      throw new Error(`${message} (wait ${waitSec}s)`);
    }
    if (code === 'notVoting' || /not in the voting phase/i.test(message)) await voteClosed(pending);
    throw new ApiError(voteResp.status, message, undefined, code);
  }
  const result = (await voteResp.json()) as { rowHash: string; castAt: string };

  // Persist the receipt locally — proof of inclusion, deliberately without
  // the choice (see AnonymousReceipt).
  const receipt: AnonymousReceipt = {
    proposalId,
    ...(election === undefined ? {} : { election }),
    ...(pending.member === undefined ? {} : { member: pending.member }),
    token: pending.token,
    preparedMsg: pending.preparedMsg,
    signature: pending.signature,
    publicKey: pending.publicKey,
    rowHash: result.rowHash,
    castAt: result.castAt,
    storedAt: new Date().toISOString(),
  };
  saveReceipt(receipt);
  // Unless the voter has changed it while it was on its way.
  const now = loadPendingBallots().find(replacedBy(pending));
  if (now?.choice === choice) clearPendingBallot(proposalId, election, pending);
  return receipt;
}

/**
 * A new choice on the ballot this device already holds, for elections where
 * the last ballot counts. Nothing is asked of the server that knows who the
 * voter is: the same token is cast again. False when there is none here.
 */
export function changeBallot(proposalId: number, election: number, choice: AnonymousChoice): PendingBallot | null {
  const waiting = getPendingBallot(proposalId, election);
  const cast = getReceipt(proposalId, election);
  if (!waiting && !cast) return null;
  const next: PendingBallot = waiting ? { ...waiting, choice } : {
    proposalId, election, ...ballotOwner(), token: cast!.token, preparedMsg: cast!.preparedMsg, signature: cast!.signature, publicKey: cast!.publicKey,
    choice, minCastTime: Date.now(), requestedAt: new Date().toISOString(),
  };
  next.change = true;
  savePendingBallot(next);
  return next;
}

/**
 * Cast every pending ballot whose privacy delay has elapsed — called once on
 * app start so a voter who closed the browser mid-delay completes their vote
 * by merely opening Mazi again, on any page. Best-effort: failures stay
 * pending and retry on the next app start or proposal-page visit.
 */
export async function castMaturedPendingBallots(): Promise<number> {
  let cast = 0;
  for (const { token } of loadPendingBallots()) {
    // Read again each time: sending the ones before it took a while.
    const pending = loadPendingBallots().find((x) => x.token === token);
    if (!pending || waitLeft(pending) > 0) continue;
    try {
      await castPendingBallot(pending);
      cast++;
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      // Counted elsewhere (double-spend) — drop it so it doesn't retry
      // forever. One whose vote has closed was dealt with in `voteClosed`;
      // anything else stays pending for retry.
      if (/already|duplicate/i.test(message)) {
        clearPendingBallot(pending.proposalId, pending.election, pending);
      }
    }
  }
  return cast;
}

/**
 * Ask the server whether a given token has been counted. The answer never
 * includes the choice: the token lives on the voter's device, so a lookup
 * that returned the choice would let anyone who demands the token prove
 * how the voter voted.
 *
 * Without cookies, and not in the address: this request holds the ballot's
 * token, and next to a session or in a log it would say whose ballot it is.
 */
export async function verifyReceipt(
  proposalId: number,
  token: string,
): Promise<{ found: false } | { found: true; castAt: string; rowHash: string }> {
  const resp = await fetch(`/api/proposals/${proposalId}/verify-receipt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': '1' },
    body: JSON.stringify({ token }),
    credentials: 'omit',
  });
  if (!resp.ok) throw new Error(`verify failed (${resp.status})`);
  return resp.json();
}
