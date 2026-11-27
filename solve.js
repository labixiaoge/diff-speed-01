// A faster drop-in for makefun-diff 1.0.0.
//
// Same answer as makefun-diff's diffPatch on every input, by the rule its
// header states: lines cut after every "\n" (a last line with no "\n" is a
// line too; two lines are equal only with the same code units, newline or
// its absence included); the common prefix is kept, then the common suffix
// of what is left; between them Myers's greedy search, deletion-preferred
// on ties, no edge pruning, every equal run followed as far as it goes;
// the patch is `makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I`
// plus hunks `@ os ol ns nl` with `=`/`-`/`+` lines, deletions before
// insertions, up to 3 context lines, runs at most 6 kept lines apart
// sharing a hunk, and a `%` line after a line with no newline.
//
// What makes this faster than the reference is representation, not a
// different search. The reference keeps every partial path as a linked
// list of components and allocates fresh path objects at every step of
// the search, so its cost is dominated by allocation and GC. This module
// runs the exact same greedy recurrence on plain integer arrays:
//
//   - each distinct line is interned once to a small integer id, and a
//     line is one integer (id * 2 + has-newline), so the snake test is a
//     single integer comparison instead of a string comparison;
//   - the search keeps, per depth d, one compact Int32Array row V[d]
//     holding the furthest old-lines-consumed per diagonal (the same
//     values the reference's paths carry in oldPos), packed in one flat
//     growing buffer; a step reads two integers, picks by the same
//     deletion-preferred rule, and follows the snake;
//   - the path is rebuilt afterwards by walking the stored rows back
//     down with the same choice rule, which reproduces the reference's
//     edit script exactly, run for run.
//
// No dependencies, no I/O, no network, deterministic.

/** The patch's first word. */
const FORMAT = 'makefun-diff/1';

/** The kept lines a hunk shows before and after each change run. */
const CONTEXT = 3;

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;

/**
 * One text's lines, cut after every "\n". `parts` are the raw pieces
 * between newlines (split's pieces); line i is parts[i] plus a "\n" when
 * i < parts.length - 1, and the last piece is a line only when it is not
 * empty. `keys[i]` is the line's integer identity (see intern below).
 */
function splitLines(text, ids) {
  const parts = text.split('\n');
  const last = parts.length - 1;
  const n = parts[last] === '' ? last : parts.length;
  const keys = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    let id = ids.get(parts[i]);
    if (id === undefined) {
      id = ids.size;
      ids.set(parts[i], id);
    }
    // A line's identity is its text plus whether it ends in "\n": the
    // last line of a text without a final newline is a different line
    // from the same text with one, even where the text matches.
    keys[i] = id * 2 + (i < last ? 1 : 0);
  }
  return { parts, n, keys };
}

/**
 * The edit script of the middle slices, as runs [kind, count] in order,
 * by the reference's greedy rule. ka/kb are the line-key arrays, the
 * slices start at po/pn and run N/M lines. The caller has already cut
 * the common prefix and suffix, so the slices are what the search runs
 * on; they may be empty or identical.
 */
function myersRuns(ka, po, N, kb, pn, M) {
  // The trace: V[d] is d+1 integers at trace[d*(d+1)/2 + j], j = 0..d,
  // diagonal k = 2j - d, holding the furthest old-lines-consumed after
  // the snake at depth d (or -1 where no path reaches that diagonal).
  // Packed rows, one flat buffer: (d+1)(d+2)/2 integers through depth d.
  let trace = new Int32Array(1 << 20);
  const ensure = (need) => {
    if (need <= trace.length) return;
    let cap = trace.length;
    while (cap < need) cap *= 2;
    const grown = new Int32Array(cap);
    grown.set(trace);
    trace = grown;
  };

  // Depth 0: the snake from the first lines, no edit yet.
  let x = 0;
  let y = 0;
  let ix = po;
  let iy = pn;
  while (ix < po + N && iy < pn + M && ka[ix] === kb[iy]) {
    ix++;
    iy++;
  }
  x = ix - po;
  y = iy - pn;
  ensure(1);
  trace[0] = x;
  if (x === N && y === M) return x > 0 ? [[KEEP, x]] : [];

  const maxEdit = N + M;
  let foundD = -1;
  let foundJ = -1;
  for (let d = 1; d <= maxEdit; d++) {
    const basePrev = ((d - 1) * d) / 2;
    const baseCur = (d * (d + 1)) / 2;
    ensure(baseCur + d + 1);
    let done = false;
    for (let j = 0; j <= d; j++) {
      const k = 2 * j - d;
      // The two predecessors at depth d-1: diagonal k-1 sits at row
      // index j-1 (when j >= 1), diagonal k+1 at row index j (when
      // j <= d-1). -1 means that diagonal holds no path.
      const xDel = j > 0 ? trace[basePrev + j - 1] : -1;
      const xIns = j < d ? trace[basePrev + j] : -1;
      // A deletion is possible while the old text has a line left on
      // that path; an insertion while the new text has one left.
      const canDel = xDel >= 0 && xDel < N;
      const canIns = xIns >= 0 && xIns - (k + 1) < M;
      if (!canDel && !canIns) {
        trace[baseCur + j] = -1;
        continue;
      }
      // The candidate further into the old text wins, the deletion
      // when both reach the same point: exactly the reference's rule.
      const byDel = canDel ? xDel + 1 : -2;
      const byIns = canIns ? xIns : -2;
      let nx;
      if (byDel >= byIns) {
        nx = xDel + 1;
      } else {
        nx = xIns;
      }
      // The snake: every run of lines equal in both, as far as it goes.
      let ny = nx - k;
      let sx = po + nx;
      let sy = pn + ny;
      const ex = po + N;
      const ey = pn + M;
      while (sx < ex && sy < ey && ka[sx] === kb[sy]) {
        sx++;
        sy++;
      }
      nx = sx - po;
      ny = sy - pn;
      trace[baseCur + j] = nx;
      if (nx === N && ny === M) {
        foundD = d;
        foundJ = j;
        done = true;
        break;
      }
    }
    if (done) break;
  }
  if (foundD < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Walk the stored rows back down. At depth dd the step onto diagonal
  // k chose the same predecessor the forward pass did, so recomputing
  // that choice from V[dd-1] gives the same pre-snake point, the same
  // kept run (the snake's length) and the same single edit.
  const runs = [];
  let d = foundD;
  let j = foundJ;
  x = trace[(d * (d + 1)) / 2 + j];
  for (let dd = d; dd >= 1; dd--) {
    const k = 2 * j - dd;
    const basePrev = ((dd - 1) * dd) / 2;
    const xDel = j > 0 ? trace[basePrev + j - 1] : -1;
    const xIns = j < dd ? trace[basePrev + j] : -1;
    const canDel = xDel >= 0 && xDel < N;
    const canIns = xIns >= 0 && xIns - (k + 1) < M;
    const byDel = canDel ? xDel + 1 : -2;
    const byIns = canIns ? xIns : -2;
    const del = byDel >= byIns;
    const xPre = del ? xDel + 1 : xIns;
    const keep = x - xPre;
    if (keep > 0) runs.push([KEEP, keep]);
    runs.push([del ? DELETE : INSERT, 1]);
    if (del) {
      x = xDel;
      j = j - 1;
    } else {
      x = xIns;
    }
  }
  if (x > 0) runs.push([KEEP, x]);
  runs.reverse();
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, parts, i) {
  return i < parts.length - 1 ? `${op}${parts[i]}\n` : `${op}${parts[i]}\n%\n`;
}

/** make.fun's own patch of input.old into input.new (the header). */
export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const ids = new Map();
  const a = splitLines(input.old, ids);
  const b = splitLines(input.new, ids);
  const n = a.n;
  const m = b.n;
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a.keys[prefix] === b.keys[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a.keys[n - 1 - suffix] === b.keys[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push([KEEP, prefix]);
  runs.push(...myersRuns(a.keys, prefix, n - prefix - suffix, b.keys, prefix, m - prefix - suffix));
  if (suffix > 0) runs.push([KEEP, suffix]);

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const [kind, count] of runs) {
    if (kind === KEEP) {
      o += count;
      p += count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DELETE) {
      c.dels += count;
      o += count;
      deleted += count;
    } else {
      c.ins += count;
      p += count;
      inserted += count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written('=', a.parts, at));
      for (let i = 0; i < c.dels; i++) out.push(written('-', a.parts, c.o + i));
      for (let i = 0; i < c.ins; i++) out.push(written('+', b.parts, c.p + i));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written('=', a.parts, at));
  }
  return out.join('');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  return diffPatch(input);
}
