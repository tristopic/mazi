# Living text («ζωντανό κείμενο»)

The third way a proposal can be decided, next to the direct vote and the older co-drafting ([DELIBERATION.md](DELIBERATION.md)). A text is published, members change it paragraph by paragraph, and nothing enters it without an open reason: either a number of members backed a change and nobody objected, or the change won a vote.

It is chosen when the proposal is made (`proposals.track = 'living'`); statutes start with it selected. The other tracks work as before.

## The ten steps

| | Step | Default length | What happens |
|---|---|---|---|
| 1 | Idea | – | the author writes |
| 2 | Preparation | – | the author's draft, seen only by them (and by the platform's administrators) |
| 3 | Publication | – | the text is cut into numbered paragraphs, the rules are frozen |
| 4 | Open | 14 days | improvements, objections, questions, support |
| 5 | Tidying | 3 days | the same; members are asked to combine what overlaps |
| 6 | Lock | 3 days, then 1 day of preview | no new 3-day periods; supports stop 2 days before the lock; the ballot can be read a day before voting |
| 7 | Change vote | 7 days | one ranked question for each paragraph with something on the ballot |
| 8 | New text | 2 days | every member can point out two sections that do not fit; if enough see the same, the final vote decides |
| 9 | Final vote | as the proposal says (7) | whole texts, ranked |
| 10 | Certification | 3 days | the server checks the ballot box and shows the result to everyone; if it does not hold, the final vote is held once more |

A locked text with nothing on the ballot goes straight to the final vote. In step 8, a pair of changes that enough members say do not fit (the limit of the ballot) becomes an extra question on the final ballot. If the new text does not win, the same ballot has already asked whether to hold another round; there are at most two. The numbers are in one object, `shared/living/rules.ts`. They are worked out when the text is published and stored with the deliberation, so they never change while members take part.

**Nobody is drawn by lot** unless the community turns it on, separately for reading the new text (`drawTextCheck`) and for checking the count (`drawCountCheck`). Admins set it in a managed community, members vote on it in an autonomous one, and it holds for texts published afterwards. A text that was published before the switches existed runs without drawn members too.

**The check of the ballot box** (`server/living/box.ts`) runs when the final vote closes and again when step 10 ends: no more ballots than signatures given out, no ballot changed or taken out of the chain, and the same numbers when counted again. A dispute by a member is shown to everyone and does not repeat the vote by itself.

**Another round** does not take back what was approved. If the members adopt a text other than the new one and ask for a round, that text is in force (`deliberations.kept`, and in the constitution) until another one is adopted, and it stays if none is.

The author can take the text back or delete it only while nobody else has taken part and nobody has voted. From the first ballot, or the first count, it belongs to the community in every later step; only an administrator of the platform can still stop it.

## How a change enters

**In three days.** An improvement that reaches the lower limit starts a 3-day period, one at a time for each paragraph. It enters the text when the period ends and the version number grows (v1.3 → v1.4), unless an objection counts: one that still stands and that a second member supports. That sends it to the vote. In a community of up to three members one objection is enough. An objection made on the last day adds one day, once, so that there is time to find the second member. It keeps counting if the 3 days stop and start again, until its maker takes it back or its points are solved; if the wording has changed meaning since, its maker is asked whether it still stands.

**By vote.** An improvement needs the higher limit to be on the ballot. An objection alone never puts it there. When an improvement ends its 3 days and another that has earned the ballot changes the same words, neither goes first: both are options of the same question, and the first stays there while it keeps the limit it had.

| Limit | Share of members | At least | At most | With 1,000 members |
|---|---|---|---|---|
| start of the 3 days | 2% | 5 | 100 | 20 |
| on the ballot | 5% | 10 | 250 | 50 |
| strong objection | 2% | 5 | 100 | 20 |
| «κι εγώ» on a question | 1% | 5 | 50 | 10 |

A member can have up to 10 open improvements and 10 unanswered questions.

In a small community a limit never asks for more than a quarter of the members (40% for the ballot), and never for fewer than two.

When a paragraph changes, the other improvements on it are carried over if they touch different words. One that touches the same words goes back to its maker, who has 5 days to adapt it. A correction that cannot change the meaning (spaces, capitals, the shape of the quotation marks, the last full stop) keeps its supports; after any other edit, also of an accent, a comma or a sign, the supporters are asked again.

Supports and objections count while the one who gave them is a member. This is checked when a limit decides something: when the 3 days start, when they end, and at the lock.

**Packages.** Up to three paragraphs whose changes only stand together are one option on the ballot and enter whole or not at all. The two sides of a conflict question are never parts of the same package, and at least one of them was changed by the vote.

## Counting

Each question is ranked and counted with the Schulze method (`shared/living/schulze.ts`). The text in force is always an option, and it stays when there is no single winner. A section changes only if at least as many members answered its question as the limit of the ballot; a package needs that in all its sections. In the final vote the community's own majority and quorum apply: texts without the majority against «no text» leave first, and the ranking picks among the rest.

Only the totals for each pair of options are published. A whole ranking is never shown: an unusual order could be used as a mark to prove a sold vote. Anyone with the table of pairs can work out the winner again.

Ballots go through the ordinary ballot box: blind signature, one row in the chain, a receipt. Two things are new. A proposal can hold several elections, each with its own key. And in these elections the last ballot counts: the browser casts again with the token it holds, and the earlier row stays in the chain marked as superseded.

A ballot is taken only while its own election is open, by the database's clock and under the lock the count takes, so it is either in the count or refused. A copy that nobody changed on its device does not replace a newer ballot cast with the same token elsewhere. A ballot still waiting on a device when its vote closes is not counted, and the member is told so there. If a count finds more ballots than signatures given out, the server logs an error and the check of the ballot box fails for everyone to see.

**What still links a member to a ballot.** The page never shows it, and the exact times are not stored: the signature and its points keep the day, the ballot the minute. But whoever holds the whole database can still guess in many cases. The rows of signatures and of ballots are numbered in the order they came, and each ballot token carries the time it became valid, which is one and a half to three minutes after its signature was given. Rows written before this keep their exact times.

## In the code

| | |
|---|---|
| `shared/living/` | the rules, the states, the text and its merging, both ballots, the reasons for a refusal. Pure functions, used by both sides |
| `server/living/session.ts` | `visit()`: lock the deliberation, bring it up to date, act, then notify |
| `server/living/clock.ts` | what time does. Everything due is done in order and as of the moment it was due, so a late sweep gives the same result |
| `server/living/acts.ts` | what members do |
| `server/living/read.ts` | what a reader gets |
| `server/storage/deliberations.ts` | the tables, and the lock |
| `server/routers/deliberations.ts` | the endpoints |
| `client/src/components/living/` | the page |

States (collecting, in its 3 days, on the ballot, …) are never stored. They are read from the facts, and `why()` in `shared/living/states.ts` is the one place that says whether an act is allowed. The server refuses with it and the buttons are drawn with it.

Every write takes the deliberation's row lock. Members of one server queue in that server first (`withLock`), so a crowd on one text does not hold all the database connections.

The text of v1.0 is read under that lock too, so an edit of the draft sent at the moment of publication is either in it or refused.

What members write is stored without the characters nobody can see (`shared/visible-text.ts`). Notices go only to those who are members when they are sent.

Every write also raises `deliberations.stamp`. The part of the page that is the same for everyone is made once for each stamp, and a browser that already has it is told so (304) without the text being sent again.

A support is sent with the version of the improvement that was on the screen, so nobody supports words they have not read.

What a member is writing stays on their own device until it is sent, under their own number. So do the answers they have put on a ballot, and these are removed when the ballot is sent or the election ends (`client/src/components/living/kept.ts`). None of it goes to the server.

`testPace` makes a day last one minute, to walk through the whole course. Only an administrator of the platform can start one.

## Trying it under load

`scripts/stress-living.ts` starts two servers on a separate database and has 2,000 members write, support, read and vote at once. One server is killed while ballots come in. It then checks that nothing was lost or counted twice, and counts the vote again on its own. It empties the database it is given, so it only accepts one whose name ends in `_stress`.

```
npm run build
DATABASE_URL=postgresql://…/mazi_stress npx tsx scripts/stress-living.ts
```

## Left out for now

- Whole alternative texts next to the published one.
- AI help: grouping of similar improvements, summaries, wording suggestions.
