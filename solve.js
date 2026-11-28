// A faster drop-in for makefun-diff 1.0.0: the same patch, the same
// edit script, by the same rule, without jsdiff's path objects.
//
// The rule, from makefun-diff's own header: lines are cut after every
// "\n"; the common prefix is kept, then the common suffix of what is
// left; between them Myers's greedy search runs from the first lines,
// each diagonal taking the furthest of a deletion or an insertion,
// the deletion when both reach the same point, never past either
// text's end, following every run of equal lines as far as it goes,
// and the first path to reach both ends is the script. The patch is
// then built the same way: hunks with 3 kept lines of context, runs
// at most 6 kept lines apart sharing a hunk, deletions before
// insertions in a run.
//
// The speed comes from how the search is stored and compared. The
// reference keeps a linked list of path objects per diagonal, a fresh
// object per step. This keeps every depth's furthest points in one
// flat Int32Array, offsets at d squared, storing x + 1 so 0 means no
// path, and backtracks from the end through those depths, which is
// the same search with the same tie-break, in plain integer
// arithmetic. Lines are interned once into integer ids, so the
// search compares one integer per line instead of two strings, and
// the answer stays exact because equal lines share an id.

export const FORMAT = 'makefun-diff/1';
export const CONTEXT = 3;

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one), and their ids. */
function tokenize(text, intern) {
  const parts = text.split('\n');
  const lines = new Array(parts.length);
  const ids = new Uint32Array(parts.length);
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) {
    const line = parts[i] + '\n';
    lines[i] = line;
    ids[i] = intern(line);
  }
  lines.length = last;
  if (parts[last] !== '') {
    const line = parts[last];
    lines[last] = line;
    ids[last] = intern(line);
  }
  return { lines, ids: ids.subarray(0, lines.length) };
}

/**
 * The runs of the edit script of oldIds into newIds: [{ kind, count }], in order.
 * V is one flat Int32Array: depth d starts at d * (d + 1) / 2 and holds d + 1 entries,
 * index i for diagonal k = 2i - d, each the furthest old-line count reached on that
 * diagonal plus one, 0 where it has no path. The backtrack re-derives each step's
 * choice from depth d - 1 with the reference's own tie-break, so the script is the
 * reference's.
 */
function editRuns(oldIds, newIds) {
  const oldLen = oldIds.length;
  const newLen = newIds.length;
  let cap = 1024 * 1024;
  let V = new Int32Array(cap);
  const ensure = (need) => {
    if (need <= cap) return;
    while (cap < need) cap *= 2;
    const next = new Int32Array(cap);
    next.set(V);
    V = next;
  };
  // Depth 0: the snake from (0, 0).
  let x = 0;
  let y = 0;
  while (x < oldLen && y < newLen && oldIds[x] === newIds[y]) {
    x++;
    y++;
  }
  V[0] = x + 1;
  if (x >= oldLen && y >= newLen) {
    return x > 0 ? [{ kind: KEEP, count: x }] : [];
  }
  const maxEdit = oldLen + newLen;
  for (let d = 1; d <= maxEdit; d++) {
    const base = (d * (d + 1)) / 2;
    ensure(base + d + 1);
    const prevBase = ((d - 1) * d) / 2;
    for (let i = 0; i <= d; i++) {
      const k = 2 * i - d;
      // Deletion's path is the previous depth's diagonal k - 1, index i - 1;
      // insertion's is diagonal k + 1, index i. Either is absent at the edges.
      const delStored = i > 0 ? V[prevBase + i - 1] : 0;
      const insStored = i < d ? V[prevBase + i] : 0;
      const delX = delStored - 1;
      const insX = insStored - 1;
      const canRemove = delStored !== 0 && delX < oldLen;
      // The insertion consumes new line insX - k - 1, so it needs insX - k <= newLen.
      const canAdd = insStored !== 0 && insX - k <= newLen;
      if (!canRemove && !canAdd) continue;
      const byDel = canRemove ? delX + 1 : -2;
      const byIns = canAdd ? insX : -2;
      x = byDel >= byIns ? byDel : byIns;
      y = x - k;
      while (x < oldLen && y < newLen && oldIds[x] === newIds[y]) {
        x++;
        y++;
      }
      V[base + i] = x + 1;
      if (x >= oldLen && y >= newLen) {
        return backtrack(V, d, i, oldLen, newLen);
      }
    }
  }
  throw new Error('makefun-diff: the search ended without reaching both ends');
}

/** The runs of the path that reached both ends at depth d, index i, walked back through V. */
function backtrack(V, d, i, oldLen, newLen) {
  const ops = [];
  let curD = d;
  let curI = i;
  let curX = V[(d * (d + 1)) / 2 + i] - 1;
  while (curD > 0) {
    const prevBase = ((curD - 1) * curD) / 2;
    const curK = 2 * curI - curD;
    const delStored = curI > 0 ? V[prevBase + curI - 1] : 0;
    const insStored = curI < curD ? V[prevBase + curI] : 0;
    const delX = delStored - 1;
    const insX = insStored - 1;
    const canRemove = delStored !== 0 && delX < oldLen;
    const canAdd = insStored !== 0 && insX - curK <= newLen;
    const byDel = canRemove ? delX + 1 : -2;
    const byIns = canAdd ? insX : -2;
    const choseDel = byDel >= byIns;
    const xStep = choseDel ? byDel : byIns;
    const snake = curX - xStep;
    if (snake > 0) ops.push(KEEP, snake);
    if (choseDel) {
      ops.push(DELETE, 1);
      curI = curI - 1;
      curX = V[prevBase + curI] - 1;
    } else {
      ops.push(INSERT, 1);
      curX = V[prevBase + curI] - 1;
    }
    curD--;
  }
  if (curX > 0) ops.push(KEEP, curX);
  // ops holds (kind, count) pairs in reverse; merge consecutive runs of a kind.
  const runs = [];
  for (let i = ops.length - 2; i >= 0; i -= 2) {
    const kind = ops[i];
    const count = ops[i + 1];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count += count;
    else runs.push({ kind, count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** make.fun's own patch of input.old into input.new. */
export function diffPatch(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  // Intern every distinct line once, so the search compares integer ids.
  const internMap = new Map();
  let nextId = 1;
  const intern = (line) => {
    let id = internMap.get(line);
    if (id === undefined) {
      id = nextId++;
      internMap.set(line, id);
    }
    return id;
  };
  const a = tokenize(input.old, intern);
  const b = tokenize(input.new, intern);
  const n = a.lines.length;
  const m = b.lines.length;
  const aIds = a.ids;
  const bIds = b.ids;
  let prefix = 0;
  while (prefix < n && prefix < m && aIds[prefix] === bIds[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && aIds[n - 1 - suffix] === bIds[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(aIds.subarray(prefix, n - suffix), bIds.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a.lines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a.lines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b.lines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a.lines[at]));
  }
  return out.join('');
}

/** The entry's answer for one case's input. */
export function run(input) {
  return diffPatch(input);
}
