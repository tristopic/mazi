import { bigserial, boolean, index, integer, jsonb, pgTable, primaryKey, serial, smallint, text, timestamp, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { LivingRules } from "../living/rules";
import type { ChangeBallot, ChangeResult, FinalBallot, FinalResult, QuestionCount } from "../living/ballot";
import type { ItemType, Outcome, Path } from "../living/states";
import { communities } from "./communities";
import { proposals } from "./proposals";
import { users } from "./users";

// ─── Living-text deliberation (Διαβούλευση «ζωντανό κείμενο») ─────
// Migration 0074. The rules are pure functions in shared/living/; these
// tables hold only facts (who, what, when). States such as «στις 3 μέρες»
// or «στο ψηφοδέλτιο» are worked out from them and never stored.
// Every write locks the deliberation's row first (see
// server/storage/deliberations.ts), so each one sees a settled picture.

/** What was adopted in an earlier round: which election, which version of the text, and when it took effect. */
export interface KeptText { electionNo: number; option: 'fast' | 'none'; major: number; minor: number; at: string }

export const deliberations = pgTable("deliberations", {
  proposalId: integer("proposal_id").primaryKey().references(() => proposals.id, { onDelete: "cascade" }),
  communityId: integer("community_id").notNull().references(() => communities.id, { onDelete: "cascade" }),
  step: smallint("step").notNull().default(0),
  cycle: smallint("cycle").notNull().default(1),
  rules: jsonb("rules").$type<LivingRules>().notNull(),
  testPace: boolean("test_pace").notNull().default(false),
  // Grows with every act, so that readers can ask whether anything changed.
  stamp: integer("stamp").notNull().default(0),
  openedAt: timestamp("opened_at"),
  tidyAt: timestamp("tidy_at"),
  quietAt: timestamp("quiet_at"),
  freezeAt: timestamp("freeze_at"),
  lockAt: timestamp("lock_at"),
  lockedAt: timestamp("locked_at"),
  stepDueAt: timestamp("step_due_at"),       // when the current step ends
  nextDueAt: timestamp("next_due_at"),       // when the sweep has something to do here
  versionMajor: smallint("version_major").notNull().default(0),
  versionMinor: integer("version_minor").notNull().default(0),
  improvementSeq: integer("improvement_seq").notNull().default(0),
  objectionSeq: integer("objection_seq").notNull().default(0),
  questionSeq: integer("question_seq").notNull().default(0),
  sourceSeq: integer("source_seq").notNull().default(0),
  commentSeq: integer("comment_seq").notNull().default(0),
  electionNo: smallint("election_no").notNull().default(0),
  outcome: text("outcome").$type<'new' | 'fast' | 'none' | 'reject' | 'withdrawn' | 'kept'>(),
  // The text a final vote adopted before another round began. It is in force meanwhile, and stays if that round adopts none.
  kept: jsonb("kept").$type<KeptText>(),
  closedAt: timestamp("closed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({
  communityIdx: index("deliberations_community_id_idx").on(t.communityId),
  dueIdx: index("deliberations_next_due_at_idx").on(t.nextDueAt),
}));

const proposalRef = () => integer("proposal_id").notNull().references(() => deliberations.proposalId, { onDelete: "cascade" });

export const deliberationVersions = pgTable("deliberation_versions", {
  proposalId: proposalRef(),
  major: smallint("major").notNull(),
  minor: integer("minor").notNull(),
  cycle: smallint("cycle").notNull(),
  kind: text("kind").$type<'published' | 'fast' | 'ballot' | 'conflict' | 'final'>().notNull(),
  itemId: integer("item_id"),
  textHash: text("text_hash").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ pk: primaryKey({ columns: [t.proposalId, t.major, t.minor] }) }));

export const deliberationBlocks = pgTable("deliberation_blocks", {
  id: serial("id").primaryKey(),
  proposalId: proposalRef(),
  cycle: smallint("cycle").notNull(),
  position: integer("position").notNull(),
  kind: text("kind").$type<'title' | 'chapter' | 'article' | 'heading' | 'text'>().notNull(),
  code: text("code"),
  article: text("article"),
  marker: text("marker"),
  text: text("text").notNull(),
  rev: integer("rev").notNull().default(1),
}, (t) => ({
  positionUnique: uniqueIndex("deliberation_blocks_position_unique").on(t.proposalId, t.cycle, t.position),
}));

export const deliberationBlockRevisions = pgTable("deliberation_block_revisions", {
  blockId: integer("block_id").notNull().references(() => deliberationBlocks.id, { onDelete: "cascade" }),
  rev: integer("rev").notNull(),
  text: text("text").notNull(),
  major: smallint("major").notNull(),
  minor: integer("minor").notNull(),
  itemId: integer("item_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ pk: primaryKey({ columns: [t.blockId, t.rev] }) }));

export const deliberationItems = pgTable("deliberation_items", {
  id: serial("id").primaryKey(),
  proposalId: proposalRef(),
  cycle: smallint("cycle").notNull(),
  type: text("type").$type<ItemType>().notNull(),
  code: text("code").notNull(),
  blockId: integer("block_id").references(() => deliberationBlocks.id, { onDelete: "cascade" }),
  parentId: integer("parent_id").references((): AnyPgColumn => deliberationItems.id, { onDelete: "set null" }),
  variantSeq: integer("variant_seq").notNull().default(0),
  targetId: integer("target_id").references((): AnyPgColumn => deliberationItems.id, { onDelete: "cascade" }),
  authorId: integer("author_id").notNull().references(() => users.id),
  // Who answers for it now: the author, or the member who adopted it.
  ownerId: integer("owner_id").notNull().references(() => users.id),
  title: text("title"),
  body: text("body").notNull().default(""),
  quote: text("quote"),
  // An improvement's whole wording of its paragraph; '' takes the paragraph out.
  text: text("text"),
  baseRev: integer("base_rev"),
  rev: integer("rev").notNull().default(1),
  path: text("path").$type<Path>().notNull().default("fast"),
  needs: integer("needs").array().notNull().default([]),
  issues: jsonb("issues").$type<string[]>().notNull().default([]),
  supportCount: integer("support_count").notNull().default(0),
  metooCount: integer("metoo_count").notNull().default(0),
  answerCount: integer("answer_count").notNull().default(0),
  commentCount: integer("comment_count").notNull().default(0),
  windowNo: integer("window_no").notNull().default(0),
  windowEndsAt: timestamp("window_ends_at"),
  queuedAt: timestamp("queued_at"),
  divertedAt: timestamp("diverted_at"),
  // Its 3 days ended on the same words as one with the ballot limit: both are voted on.
  seatedAt: timestamp("seated_at"),
  // The 3-day period that was given a day more, so that it is given once.
  extendedNo: integer("extended_no"),
  // On an objection: the 3-day period of its target it was made (or confirmed) in.
  inWindowNo: integer("in_window_no"),
  needsRebaseSince: timestamp("needs_rebase_since"),
  withdrawnAt: timestamp("withdrawn_at"),
  withdrawnReason: text("withdrawn_reason").$type<'owner' | 'expired'>(),
  mergedAt: timestamp("merged_at"),
  mergedViaId: integer("merged_via_id").references((): AnyPgColumn => deliberationItems.id, { onDelete: "set null" }),
  outcome: text("outcome").$type<Outcome>(),
  solvedAt: timestamp("solved_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => ({
  codeUnique: uniqueIndex("deliberation_items_code_unique").on(t.proposalId, t.code),
  blockIdx: index("deliberation_items_block_id_idx").on(t.blockId, t.type),
  targetIdx: index("deliberation_items_target_id_idx").on(t.targetId),
  ownerIdx: index("deliberation_items_owner_id_idx").on(t.ownerId, t.proposalId),
}));

export const deliberationItemRevisions = pgTable("deliberation_item_revisions", {
  itemId: integer("item_id").notNull().references(() => deliberationItems.id, { onDelete: "cascade" }),
  rev: integer("rev").notNull(),
  text: text("text"),
  body: text("body").notNull(),
  baseRev: integer("base_rev"),
  why: text("why").$type<'made' | 'edited' | 'carried' | 'adapted' | 'adopted'>().notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ pk: primaryKey({ columns: [t.itemId, t.rev] }) }));

export const deliberationSolutions = pgTable("deliberation_solutions", {
  objectionId: integer("objection_id").notNull().references(() => deliberationItems.id, { onDelete: "cascade" }),
  issueNo: smallint("issue_no").notNull(),
  improvementId: integer("improvement_id").notNull().references(() => deliberationItems.id, { onDelete: "cascade" }),
}, (t) => ({ pk: primaryKey({ columns: [t.objectionId, t.issueNo, t.improvementId] }) }));

export const deliberationSupports = pgTable("deliberation_supports", {
  itemId: integer("item_id").notNull().references(() => deliberationItems.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // The wording that was supported; it counts only while it is the current one.
  rev: integer("rev").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({
  pk: primaryKey({ columns: [t.itemId, t.userId] }),
  userIdx: index("deliberation_supports_user_id_idx").on(t.userId),
}));

export const deliberationComments = pgTable("deliberation_comments", {
  id: serial("id").primaryKey(),
  proposalId: proposalRef(),
  code: text("code").notNull(),
  blockId: integer("block_id").references(() => deliberationBlocks.id, { onDelete: "cascade" }),
  itemId: integer("item_id").references(() => deliberationItems.id, { onDelete: "cascade" }),
  parentId: integer("parent_id").references((): AnyPgColumn => deliberationComments.id, { onDelete: "cascade" }),
  depth: smallint("depth").notNull().default(1),
  kind: text("kind").$type<'comment' | 'answer'>().notNull().default("comment"),
  authorId: integer("author_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  usefulCount: integer("useful_count").notNull().default(0),
  withdrawnAt: timestamp("withdrawn_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ codeUnique: uniqueIndex("deliberation_comments_code_unique").on(t.proposalId, t.code) }));

export const deliberationArguments = pgTable("deliberation_arguments", {
  id: serial("id").primaryKey(),
  itemId: integer("item_id").notNull().references(() => deliberationItems.id, { onDelete: "cascade" }),
  side: text("side").$type<'pro' | 'con'>().notNull(),
  authorId: integer("author_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  usefulCount: integer("useful_count").notNull().default(0),
  withdrawnAt: timestamp("withdrawn_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const deliberationSources = pgTable("deliberation_sources", {
  id: serial("id").primaryKey(),
  proposalId: proposalRef(),
  code: text("code").notNull(),
  blockId: integer("block_id").references(() => deliberationBlocks.id, { onDelete: "cascade" }),
  itemId: integer("item_id").references(() => deliberationItems.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  url: text("url"),
  note: text("note"),
  addedBy: integer("added_by").notNull().references(() => users.id),
  challengeCount: integer("challenge_count").notNull().default(0),
  withdrawnAt: timestamp("withdrawn_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ codeUnique: uniqueIndex("deliberation_sources_code_unique").on(t.proposalId, t.code) }));

export const deliberationSourceChallenges = pgTable("deliberation_source_challenges", {
  sourceId: integer("source_id").notNull().references(() => deliberationSources.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ pk: primaryKey({ columns: [t.sourceId, t.userId] }) }));

export const deliberationOpinions = pgTable("deliberation_opinions", {
  itemId: integer("item_id").notNull().references(() => deliberationItems.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  stance: text("stance").$type<'pos' | 'neu' | 'neg'>().notNull(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ pk: primaryKey({ columns: [t.itemId, t.userId] }) }));

export type MarkKind = 'metoo' | 'useful' | 'follow' | 'save' | 'agree';
export type MarkTarget = 'item' | 'comment' | 'argument' | 'flag';
export const deliberationMarks = pgTable("deliberation_marks", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind").$type<MarkKind>().notNull(),
  target: text("target").$type<MarkTarget>().notNull(),
  targetId: integer("target_id").notNull(),
  proposalId: proposalRef(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ pk: primaryKey({ columns: [t.userId, t.kind, t.target, t.targetId] }) }));

/** What anyone can check about a ballot box, checked. `ok` when all of it holds. */
export interface BoxCheck {
  at: string;
  ok: boolean;
  /** Not more ballots than signatures given out. */
  enough: boolean;
  ballots: number;
  signatures: number;
  /** The chain of ballots is unbroken: none was changed, added or taken out. */
  chain: boolean;
  /** Counting the box again gives the same numbers. */
  recount: boolean;
}

/** What a closed election holds: the count per question and what it decided. */
export interface ElectionResult {
  questions: QuestionCount[];
  ballots: number;
  invalid: number;
  /** Signatures given out, only when there are more ballots than that: something is wrong with the count. */
  issued?: number;
  /** The automatic check of the ballot box: after the count, and again when certification ends. */
  box?: BoxCheck;
  change?: ChangeResult;
  final?: FinalResult;
}

export const deliberationElections = pgTable("deliberation_elections", {
  proposalId: proposalRef(),
  no: smallint("no").notNull(),
  kind: text("kind").$type<'change' | 'final'>().notNull(),
  cycle: smallint("cycle").notNull(),
  ballot: jsonb("ballot").$type<ChangeBallot | FinalBallot>().notNull(),
  // Members who may vote: those who had joined by membersUntil.
  eligible: integer("eligible").notNull(),
  membersUntil: timestamp("members_until").notNull(),
  opensAt: timestamp("opens_at").notNull(),
  closesAt: timestamp("closes_at").notNull(),
  closedAt: timestamp("closed_at"),
  result: jsonb("result").$type<ElectionResult>(),
}, (t) => ({ pk: primaryKey({ columns: [t.proposalId, t.no] }) }));

export const deliberationChecks = pgTable("deliberation_checks", {
  id: serial("id").primaryKey(),
  proposalId: proposalRef(),
  electionNo: smallint("election_no").notNull(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  drawnAt: timestamp("drawn_at").notNull(),
  dueAt: timestamp("due_at").notNull(),
  replacedAt: timestamp("replaced_at"),
  doneAt: timestamp("done_at"),
  verdict: text("verdict").$type<'ok' | 'problem'>(),
  note: text("note"),
}, (t) => ({ memberUnique: uniqueIndex("deliberation_checks_member_unique").on(t.proposalId, t.electionNo, t.userId) }));

export const deliberationFlags = pgTable("deliberation_flags", {
  id: serial("id").primaryKey(),
  proposalId: proposalRef(),
  electionNo: smallint("election_no").notNull(),
  kind: text("kind").$type<'conflict' | 'dispute'>().notNull(),
  authorId: integer("author_id").notNull().references(() => users.id),
  blockA: text("block_a"),
  blockB: text("block_b"),
  reason: text("reason").notNull(),
  status: text("status").$type<'open' | 'confirmed' | 'rejected'>().notNull().default("open"),
  answer: text("answer"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const deliberationEvents = pgTable("deliberation_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  proposalId: proposalRef(),
  type: text("type").notNull(),
  actorId: integer("actor_id").references(() => users.id),
  itemId: integer("item_id").references(() => deliberationItems.id, { onDelete: "set null" }),
  blockId: integer("block_id").references(() => deliberationBlocks.id, { onDelete: "set null" }),
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ proposalIdx: index("deliberation_events_proposal_id_idx").on(t.proposalId, t.id) }));

export type Deliberation = typeof deliberations.$inferSelect;
export type DeliberationVersion = typeof deliberationVersions.$inferSelect;
export type DeliberationBlock = typeof deliberationBlocks.$inferSelect;
export type DeliberationItem = typeof deliberationItems.$inferSelect;
export type DeliberationComment = typeof deliberationComments.$inferSelect;
export type DeliberationArgument = typeof deliberationArguments.$inferSelect;
export type DeliberationSource = typeof deliberationSources.$inferSelect;
export type DeliberationOpinion = typeof deliberationOpinions.$inferSelect;
export type DeliberationElection = typeof deliberationElections.$inferSelect;
export type DeliberationCheck = typeof deliberationChecks.$inferSelect;
export type DeliberationFlag = typeof deliberationFlags.$inferSelect;
export type DeliberationEvent = typeof deliberationEvents.$inferSelect;
