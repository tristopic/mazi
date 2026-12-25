/**
 * The text as numbered paragraphs, and what happens to words when it changes.
 *
 * `splitText` cuts a published text into blocks. Headings stay as they are;
 * every other block is a paragraph with a code of its own — §3.2 inside
 * article 3, §Π.1 before the first article, §4 in a text without articles —
 * and is what a member selects, changes and votes on.
 *
 * `mergeWords` is how two changes to the same paragraph live together: a
 * change that touches other words than the one that just entered is carried
 * over to the new wording; one that touches the same words needs its maker
 * (Κ2, Κ10).
 */
import { readableBlocks, type ReadableBlock } from '../readable-text';

export interface TextBlock {
  kind: 'title' | 'chapter' | 'article' | 'heading' | 'text';
  /** The paragraph's code without «§»; null for headings. */
  code: string | null;
  /** The article a block belongs to ('3', '5Α'), 'Π' for what comes before the first one, null in a text without articles. */
  article: string | null;
  /** «1.» or «2)» as written, shown before the text and not part of it. */
  marker: string | null;
  text: string;
}

export const PREAMBLE = 'Π';
const NUMBER_MARKER = /^(\d{1,3})[.)]$/;

interface Unit { marker: string | null; number: string | null; lines: string[] }

/** The paragraphs of one article (or of a text without articles). */
function unitsOf(blocks: Extract<ReadableBlock, { kind: 'paragraph' | 'item' }>[], sequential: boolean): { units: Unit[]; numbered: boolean } {
  const units: Unit[] = [];
  const hasNumbers = blocks.some((b) => b.kind === 'item' && NUMBER_MARKER.test(b.marker));
  for (const b of blocks) {
    if (b.kind === 'item') {
      const m = b.marker.match(NUMBER_MARKER);
      if (m) { units.push({ marker: b.marker, number: m[1], lines: [...b.lines] }); continue; }
      // «α)», «-», «•» belong to the paragraph they stand under.
      const line = `${b.marker} ${b.lines.join('\n')}`;
      const prev = units[units.length - 1];
      if (prev) prev.lines.push(line); else units.push({ marker: null, number: null, lines: [line] });
      continue;
    }
    const prev = units[units.length - 1];
    // Inside a numbered article a loose paragraph continues the number above it.
    if (hasNumbers && !sequential && prev) prev.lines.push(...b.lines);
    else units.push({ marker: null, number: null, lines: [...b.lines] });
  }
  const numbers = units.filter((u) => u.number).map((u) => u.number!);
  return { units, numbered: !sequential && hasNumbers && new Set(numbers).size === numbers.length };
}

export function splitText(text: string): TextBlock[] {
  const blocks = readableBlocks(text);
  const hasArticles = blocks.some((b) => b.kind === 'article');
  const repeats = (() => { const seen = new Set<string>(); return blocks.some((b) => b.kind === 'article' && (seen.has(b.number) || !seen.add(b.number))); })();
  const out: TextBlock[] = [];
  let article: string | null = hasArticles ? PREAMBLE : null;
  let count = 0;
  let nth = 0;
  let run: Extract<ReadableBlock, { kind: 'paragraph' | 'item' }>[] = [];
  const used = new Set<string>();

  const unique = (code: string) => { let c = code; for (let i = 2; used.has(c); i++) c = `${code}-${i}`; used.add(c); return c; };
  const flush = () => {
    if (run.length === 0) return;
    const { units, numbered } = unitsOf(run, !hasArticles || article === PREAMBLE);
    for (const u of units) {
      count += 1;
      const n = numbered ? u.number : String(count);
      // The opening words of a numbered article carry the article's own code: §3, then §3.1.
      const code = article === null ? String(count) : n === null ? article : `${article}.${n}`;
      out.push({ kind: 'text', code: unique(code), article, marker: u.marker, text: u.lines.join('\n').trim() });
    }
    run = [];
  };

  for (const b of blocks) {
    if (b.kind === 'paragraph' || b.kind === 'item') { run.push(b); continue; }
    flush();
    if (b.kind === 'article') {
      nth += 1;
      // The same number twice (a quoted law, two versions of one article): tell them apart by order.
      article = repeats ? `${b.number}(${nth})` : b.number;
      count = 0;
    }
    out.push({ kind: b.kind, code: null, article: b.kind === 'title' ? null : article, marker: null, text: b.text });
  }
  flush();
  return out.filter((b) => b.kind !== 'text' || b.text.length > 0);
}

/**
 * The whole text again from its blocks. A paragraph whose text is empty has
 * been taken out. A heading that only its «##» or its bold letters made one
 * is written with «##», or the next reading would take it for a paragraph.
 * `marks: false` is how it was written before; versions made then have their
 * hash from it.
 */
export function composeText(blocks: Pick<TextBlock, 'kind' | 'marker' | 'text'>[], marks = true): string {
  const hasArticles = blocks.some((b) => b.kind === 'article');
  const marked = (b: Pick<TextBlock, 'kind' | 'text'>) => {
    if (!marks || (b.kind !== 'heading' && b.kind !== 'title')) return false;
    if (readableBlocks(b.text)[0]?.kind === 'title') return false; // in capitals
    // One line above the articles is read as the title by its place.
    return !(b.kind === 'title' && hasArticles && b.text.length <= 120 && !/[.;!?,]$/.test(b.text) && readableBlocks(b.text)[0]?.kind === 'paragraph');
  };
  return blocks
    .filter((b) => b.text.trim().length > 0)
    .map((b) => (b.kind === 'text' && b.marker ? `${b.marker} ${b.text}` : marked(b) ? `## ${b.text}` : b.text))
    .join('\n\n');
}

// ─── Words ───────────────────────────────────────────────────────────────

export const words = (s: string): string[] => s.match(/\s+|[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) ?? [];

/** Above this the two wordings are compared as one block: whole-text rewrites, not edits. One comparison takes a few milliseconds at most. */
const MAX_CELLS = 500_000;

/**
 * The same table as in `matches`, only near its diagonal: two long wordings
 * with few differences never leave it, so the answer is the same for a small
 * part of the work. Null when they differ too much for that.
 */
function nearDiagonal(a: string[], b: string[], s: number, n: number, m: number): ((i: number, j: number) => number) | null {
  for (let reach = 32; ; reach *= 2) {
    const w = 2 * reach + 1;
    if ((n + 1) * w > MAX_CELLS) return null;
    if (Math.abs(n - m) > reach) continue;
    const t = new Uint32Array((n + 1) * w);
    const at = (i: number, j: number) => { const k = j - i + reach; return k < 0 || k >= w || i > n || j > m ? 0 : t[i * w + k]; };
    for (let i = n - 1; i >= 0; i--) {
      const word = a[s + i];
      for (let j = Math.min(m - 1, i + reach), end = Math.max(0, i - reach); j >= end; j--) {
        const c = i * w + j - i + reach;
        const down = j - i + reach > 0 ? t[c + w - 1] : 0;
        const right = j - i + reach < w - 1 ? t[c + 1] : 0;
        t[c] = word === b[s + j] ? t[c + w] + 1 : down > right ? down : right;
      }
    }
    // With d words added or removed, no best match goes further than d from the diagonal.
    if (n + m - 2 * at(0, 0) <= reach) return at;
  }
}

/** Pairs [i, j] of equal words, in order: a longest common subsequence. */
function matches(a: string[], b: string[]): [number, number][] | null {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const n = a.length - s - e;
  const m = b.length - s - e;
  const out: [number, number][] = [];
  for (let i = 0; i < s; i++) out.push([i, i]);
  if (n > 0 && m > 0) {
    const w = m + 1;
    let at: ((i: number, j: number) => number) | null;
    if (n * m > MAX_CELLS) at = nearDiagonal(a, b, s, n, m);
    else {
      const t = new Uint32Array((n + 1) * w);
      for (let i = n - 1; i >= 0; i--) {
        for (let j = m - 1; j >= 0; j--) {
          t[i * w + j] = a[s + i] === b[s + j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
        }
      }
      at = (i, j) => t[i * w + j];
    }
    if (!at) return null;
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[s + i] === b[s + j]) { out.push([s + i, s + j]); i++; j++; }
      else if (at(i + 1, j) >= at(i, j + 1)) i++;
      else j++;
    }
  }
  for (let i = e; i > 0; i--) out.push([a.length - i, b.length - i]);
  return out;
}

export interface DiffPart { op: 'same' | 'add' | 'del'; text: string }

/** The change from one wording to the other, word by word, for reading. */
export function diffWords(from: string, to: string): DiffPart[] {
  const a = words(from);
  const b = words(to);
  const pairs = matches(a, b);
  if (!pairs) return [{ op: 'del', text: from }, { op: 'add', text: to }];
  const out: DiffPart[] = [];
  const push = (op: DiffPart['op'], text: string) => {
    if (!text) return;
    const last = out[out.length - 1];
    if (last && last.op === op) last.text += text; else out.push({ op, text });
  };
  let i = 0;
  let j = 0;
  for (const [x, y] of [...pairs, [a.length, b.length] as [number, number]]) {
    push('del', a.slice(i, x).join(''));
    push('add', b.slice(j, y).join(''));
    if (x < a.length) push('same', a[x]);
    i = x + 1;
    j = y + 1;
  }
  return phrases(out);
}

/**
 * Changes as people read them: words with nothing but a space between them
 * change together, and «1/2» becomes «1/4», not «1/» and then another digit.
 */
function phrases(parts: DiffPart[]): DiffPart[] {
  const out: DiffPart[] = [];
  let del = '';
  let add = '';
  const flush = () => {
    const before = out[out.length - 1];
    const number = del && add && before?.op === 'same' && /^\p{N}/u.test(del) && /^\p{N}/u.test(add) ? /\p{N}+[/.,:]$/u.exec(before.text)?.[0] : undefined;
    if (number) {
      before.text = before.text.slice(0, -number.length);
      if (!before.text) out.pop();
      del = number + del;
      add = number + add;
    }
    if (del) out.push({ op: 'del', text: del });
    if (add) out.push({ op: 'add', text: add });
    del = add = '';
  };
  parts.forEach((p, i) => {
    if (p.op === 'del') del += p.text;
    else if (p.op === 'add') add += p.text;
    else if (del && add && !p.text.trim() && i + 1 < parts.length) { del += p.text; add += p.text; }
    else { flush(); out.push({ ...p }); }
  });
  flush();
  return out;
}

interface Edit { start: number; end: number; put: string[] }

/** What changed from `base` to `next`, as replacements of ranges of `base`. */
function edits(base: string[], next: string[]): Edit[] | null {
  const pairs = matches(base, next);
  if (!pairs) return null;
  const out: Edit[] = [];
  let i = 0;
  let j = 0;
  for (const [x, y] of [...pairs, [base.length, next.length] as [number, number]]) {
    if (x > i || y > j) out.push({ start: i, end: x, put: next.slice(j, y) });
    i = x + 1;
    j = y + 1;
  }
  return out;
}

/**
 * `mine` written over `base`, carried onto `theirs`, the wording that took
 * base's place. Null when both changed the same words (or words side by
 * side, where the order of the two could not be known).
 */
export function mergeWords(base: string, theirs: string, mine: string): string | null {
  if (mine === theirs || base === mine) return theirs;
  if (base === theirs) return mine;
  const b = words(base);
  const a = edits(b, words(theirs));
  const c = edits(b, words(mine));
  if (!a || !c) return null;
  const all = [...a.map((e) => ({ ...e, by: 0 })), ...c.map((e) => ({ ...e, by: 1 }))].sort((x, y) => x.start - y.start || x.end - y.end);
  const out: string[] = [];
  let at = 0;
  let prev: (typeof all)[number] | null = null;
  for (const e of all) {
    if (prev && prev.by !== e.by && e.start <= prev.end) {
      // The same change made twice is one change.
      if (e.start === prev.start && e.end === prev.end && e.put.join('') === prev.put.join('')) continue;
      return null;
    }
    out.push(...b.slice(at, e.start), ...e.put);
    at = e.end;
    prev = e;
  }
  out.push(...b.slice(at));
  return out.join('');
}

/**
 * A wording without what cannot change its meaning: how much space there is,
 * capitals, the final sigma, the shape of the quotation marks, a space next
 * to punctuation between words, and the full stop at the very end. Everything
 * else is meaning: «ποτέ» is not «πότε», «όχι, πληρώνει» is not «όχι
 * πληρώνει», and next to a digit every sign counts (5%, -5, 1,5).
 */
const meaning = (s: string) => s.normalize('NFC')
  .replace(/(?<!\p{N})[«»“”„"](?!\p{N})/gu, '"').replace(/(?<!\p{N})[‘’‚'](?!\p{N})/gu, "'")
  .toLowerCase().replace(/ς/g, 'σ')
  .replace(/\s+/gu, ' ').trim()
  .replace(/(?<=\p{L}) (?=[,.;:·!?)](?!\p{N}))/gu, '').replace(/(?<=(?<!\p{N})[,.;:·!?(]) (?=\p{L})/gu, '')
  .replace(/(?<!\p{N})[.…]+$/u, '');

/** Whether an edit changes more than that, so that those who supported or objected are asked again (Κ2). */
export const changesMeaning = (before: string, after: string) => meaning(before) !== meaning(after);
