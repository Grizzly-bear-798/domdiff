import {indexOf as iOF} from 'uarray';

/**
 * Insert `children[start..end)` into `parent`, just before the `before` node.
 * Each item is resolved to its node via `get(item, 1)`.
 *
 * When `parent` is a `<select>`, the first inserted `<option>` that is
 * `selected` sets `parent.selectedIndex`, so the active selection is preserved
 * across the insertion.
 *
 * @param {(item: any, info: number) => Node} get Item-to-node accessor; called with info `1`.
 * @param {Node} parent The parent node receiving the new children.
 * @param {any[]} children Source list to read items from.
 * @param {number} start Inclusive start index into `children`.
 * @param {number} end Exclusive end index into `children`.
 * @param {Node|null} before Existing reference child to insert before, or `null` to append at the end.
 * @returns {void}
 */
export const append = (get, parent, children, start, end, before) => {
  const isSelect = 'selectedIndex' in parent;
  let noSelection = isSelect;
  while (start < end) {
    const child = get(children[start], 1);
    parent.insertBefore(child, before);
    if (isSelect && noSelection && child.selected) {
      noSelection = !noSelection;
      let {selectedIndex} = parent;
      parent.selectedIndex = selectedIndex < 0 ?
        start :
        iOF.call(parent.querySelectorAll('option'), child);
    }
    start++;
  }
};

/**
 * Default `compare`: loose equality between two items.
 * @param {any} a
 * @param {any} b
 * @returns {boolean} `true` when `a == b`.
 */
export const eqeq = (a, b) => a == b;

/**
 * Default `node` accessor: returns the item unchanged (the item *is* the node).
 * @param {any} O
 * @returns {any} `O`.
 */
export const identity = O => O;

/**
 * Find where the shorter `lessNodes[lessStart..lessEnd)` block appears as a
 * contiguous run inside the longer `moreNodes[moreStart..moreEnd)` window.
 *
 * Used to detect that one changed range is a contiguous sub-sequence of the
 * other, so the diff can be expressed as pure insertions or pure removals
 * around the shared block.
 *
 * This is a forward, non-backtracking scan: after a partial match fails it
 * resumes *after* the last compared position instead of backtracking by one.
 * That keeps it close to linear, but means it may return `-1` even when a match
 * technically exists; callers treat `-1` as "no simple sub-sequence" and fall
 * back to a fuller diff.
 *
 * @param {any[]} moreNodes The longer list to search within.
 * @param {number} moreStart Inclusive start index into `moreNodes`.
 * @param {number} moreEnd Exclusive end index into `moreNodes`.
 * @param {any[]} lessNodes The shorter list whose block is searched for.
 * @param {number} lessStart Inclusive start index into `lessNodes`.
 * @param {number} lessEnd Exclusive end index into `lessNodes`.
 * @param {(a: any, b: any) => boolean} compare Equality test.
 * @returns {number} The start index in `moreNodes` where the block matches, or `-1`.
 */
export const indexOf = (
  moreNodes,
  moreStart,
  moreEnd,
  lessNodes,
  lessStart,
  lessEnd,
  compare
) => {
  const length = lessEnd - lessStart;
  /* istanbul ignore if */
  if (length < 1)
    return -1;
  while ((moreEnd - moreStart) >= length) {
    let m = moreStart;
    let l = lessStart;
    while (
      m < moreEnd &&
      l < lessEnd &&
      compare(moreNodes[m], lessNodes[l])
    ) {
      m++;
      l++;
    }
    if (l === lessEnd)
      return moreStart;
    moreStart = m + 1;
  }
  return -1;
};

/**
 * Detect whether the current range is the exact reverse of the future range,
 * letting `domdiff` flip the order with a single re-append instead of a full diff.
 *
 * Walks `currentNodes` forward from `currentStart` while comparing against
 * `futureNodes` backward from `futureEnd`, consuming one item from each side per
 * match. It reports a reversal only when `futureEnd` unwinds all the way to `0`.
 * The caller consults it solely when the two ranges are the same length (e.g. a
 * whole list whose order has been flipped); other re-orders fall through to the
 * general diff.
 *
 * @param {any[]} futureNodes The future list.
 * @param {number} futureEnd Exclusive end index into `futureNodes` to match backward from.
 * @param {any[]} currentNodes The current list.
 * @param {number} currentStart Inclusive start index into `currentNodes`.
 * @param {number} currentEnd Exclusive end index into `currentNodes`.
 * @param {(a: any, b: any) => boolean} compare Equality test.
 * @returns {boolean} `true` when the current range reversed equals the future range.
 */
export const isReversed = (
  futureNodes,
  futureEnd,
  currentNodes,
  currentStart,
  currentEnd,
  compare
) => {
  while (
    currentStart < currentEnd &&
    compare(
      currentNodes[currentStart],
      futureNodes[futureEnd - 1]
    )) {
      currentStart++;
      futureEnd--;
    };
  return futureEnd === 0;
};

/**
 * Resolve the DOM node that an inserted block should be placed before — i.e. the
 * `insertBefore` reference used when appending.
 *
 * @param {(item: any, info: number) => Node} get Item-to-node accessor.
 * @param {any[]} list The list to read a reference item from.
 * @param {number} i Index of the item that follows the insertion point.
 * @param {number} length Length of `list` (the boundary for `i`).
 * @param {Node|null} before Fallback reference when there is no node after the block.
 * @returns {Node|null} `node(list[i], 0)` when `i` is in range; otherwise the
 *   `nextSibling` of the previous node (`node(list[i - 1], -0).nextSibling`); or
 *   `before` when the list is empty.
 */
export const next = (get, list, i, length, before) => i < length ?
              get(list[i], 0) :
              (0 < i ?
                get(list[i - 1], -0).nextSibling :
                before);

/**
 * Remove `children[start..end)` from the DOM. Each item is resolved via
 * `get(item, -1)` and detached through its `remove()` method (falling back to
 * `parentNode.removeChild`).
 *
 * @param {(item: any, info: number) => Node} get Item-to-node accessor; called with info `-1`.
 * @param {any[]} children Source list to read items from.
 * @param {number} start Inclusive start index into `children`.
 * @param {number} end Exclusive end index into `children`.
 * @returns {void}
 */
export const remove = (get, children, start, end) => {
  while (start < end)
    drop(get(children[start++], -1));
};

// - - - - - - - - - - - - - - - - - - -
// diff related constants and utilities
// - - - - - - - - - - - - - - - - - - -

// Edit-script opcodes shared by the diff producers (HS, OND) and applyDiff.
const DELETION = -1;  // remove a node that exists only in the current list
const INSERTION = 1;  // insert a node that exists only in the future list
const SKIP = 0;       // keep a node common to both lists (a diagonal/equality)
// Maximum edit distance the O(ND) pass will explore before giving up and
// letting the Hunt-Szymanski fallback (HS) take over.
const SKIP_OND = 50;

/**
 * Hunt-Szymanski style diff: the fallback used when the Myers O(ND) pass bails
 * out because there are too many changes. It computes a longest common
 * subsequence using a patience-sorting threshold array (`tresh`) plus a
 * back-link chain (`link`) resolved with the binary search {@link findK}, then
 * walks the links backward to emit the edit script.
 *
 * Only the changed windows are considered: `futureNodes[futureStart..futureEnd)`
 * against `currentNodes[currentStart..currentEnd)`.
 *
 * @param {any[]} futureNodes The future list.
 * @param {number} futureStart Inclusive start index of the future window.
 * @param {number} futureEnd Exclusive end index of the future window.
 * @param {number} futureChanges Length of the future window (`futureEnd - futureStart`).
 * @param {any[]} currentNodes The current list.
 * @param {number} currentStart Inclusive start index of the current window.
 * @param {number} currentEnd Exclusive end index of the current window.
 * @param {number} currentChanges Length of the current window (`currentEnd - currentStart`).
 * @returns {number[]} An edit script of SKIP / INSERTION / DELETION opcodes,
 *   ordered from the start of the changed window to its end.
 */
const HS = (
  futureNodes,
  futureStart,
  futureEnd,
  futureChanges,
  currentNodes,
  currentStart,
  currentEnd,
  currentChanges
) => {

  let k = 0;
  /* istanbul ignore next */
  let minLen = futureChanges < currentChanges ? futureChanges : currentChanges;
  const link = Array(minLen++);
  const tresh = Array(minLen);
  tresh[0] = -1;

  for (let i = 1; i < minLen; i++)
    tresh[i] = currentEnd;

  const nodes = currentNodes.slice(currentStart, currentEnd);

  for (let i = futureStart; i < futureEnd; i++) {
    const index = nodes.indexOf(futureNodes[i]);
    if (-1 < index) {
      const idxInOld = index + currentStart;
      k = findK(tresh, minLen, idxInOld);
      /* istanbul ignore else */
      if (-1 < k) {
        tresh[k] = idxInOld;
        link[k] = {
          newi: i,
          oldi: idxInOld,
          prev: link[k - 1]
        };
      }
    }
  }

  k = --minLen;
  --currentEnd;
  while (tresh[k] > currentEnd) --k;

  minLen = currentChanges + futureChanges - k;
  const diff = Array(minLen);
  let ptr = link[k];
  --futureEnd;
  while (ptr) {
    const {newi, oldi} = ptr;
    while (futureEnd > newi) {
      diff[--minLen] = INSERTION;
      --futureEnd;
    }
    while (currentEnd > oldi) {
      diff[--minLen] = DELETION;
      --currentEnd;
    }
    diff[--minLen] = SKIP;
    --futureEnd;
    --currentEnd;
    ptr = ptr.prev;
  }
  while (futureEnd >= futureStart) {
    diff[--minLen] = INSERTION;
    --futureEnd;
  }
  while (currentEnd >= currentStart) {
    diff[--minLen] = DELETION;
    --currentEnd;
  }
  return diff;
};

// this is pretty much the same petit-dom code without the delete map part
// https://github.com/yelouafi/petit-dom/blob/bd6f5c919b5ae5297be01612c524c40be45f14a7/src/vdom.js#L556-L561
/**
 * Myers' O(ND) diff over the changed windows. `rows` is the number of future
 * changes, `cols` the number of current changes. It greedily extends the
 * furthest-reaching paths through the edit graph: diagonal edges are equalities,
 * vertical edges insertions, horizontal edges deletions.
 *
 * Returns `null` (so the caller can fall back to {@link HS}) once the edit
 * distance `d` exceeds {@link SKIP_OND}, bounding the cost on large changes.
 *
 * @param {any[]} futureNodes The future list.
 * @param {number} futureStart Inclusive start index of the future window.
 * @param {number} rows Number of future changes (window height).
 * @param {any[]} currentNodes The current list.
 * @param {number} currentStart Inclusive start index of the current window.
 * @param {number} cols Number of current changes (window width).
 * @param {(a: any, b: any) => boolean} compare Equality test.
 * @returns {number[]|null} An edit script of SKIP / INSERTION / DELETION
 *   opcodes, or `null` when the edit distance is too large.
 */
const OND = (
  futureNodes,
  futureStart,
  rows,
  currentNodes,
  currentStart,
  cols,
  compare
) => {
  const length = rows + cols;
  const v = [];
  let d, k, r, c, pv, cv, pd;
  outer: for (d = 0; d <= length; d++) {
    /* istanbul ignore if */
    if (d > SKIP_OND)
      return null;
    pd = d - 1;
    /* istanbul ignore next */
    pv = d ? v[d - 1] : [0, 0];
    cv = v[d] = [];
    for (k = -d; k <= d; k += 2) {
      if (k === -d || (k !== d && pv[pd + k - 1] < pv[pd + k + 1])) {
        c = pv[pd + k + 1];
      } else {
        c = pv[pd + k - 1] + 1;
      }
      r = c - k;
      while (
        c < cols &&
        r < rows &&
        compare(
          currentNodes[currentStart + c],
          futureNodes[futureStart + r]
        )
      ) {
        c++;
        r++;
      }
      if (c === cols && r === rows) {
        break outer;
      }
      cv[d + k] = c;
    }
  }

  const diff = Array(d / 2 + length / 2);
  let diffIdx = diff.length - 1;
  for (d = v.length - 1; d >= 0; d--) {
    while (
      c > 0 &&
      r > 0 &&
      compare(
        currentNodes[currentStart + c - 1],
        futureNodes[futureStart + r - 1]
      )
    ) {
      // diagonal edge = equality
      diff[diffIdx--] = SKIP;
      c--;
      r--;
    }
    if (!d)
      break;
    pd = d - 1;
    /* istanbul ignore next */
    pv = d ? v[d - 1] : [0, 0];
    k = c - r;
    if (k === -d || (k !== d && pv[pd + k - 1] < pv[pd + k + 1])) {
      // vertical edge = insertion
      r--;
      diff[diffIdx--] = INSERTION;
    } else {
      // horizontal edge = deletion
      c--;
      diff[diffIdx--] = DELETION;
    }
  }
  return diff;
};

/**
 * Apply an edit script (from {@link OND} or {@link HS}) to the DOM in two passes.
 *
 * Pass 1 walks the script and performs every INSERTION at its target position,
 * recording the inserted items in a `live` set; SKIP and DELETION only advance
 * the cursors. Pass 2 walks the script again and, for each DELETION, removes the
 * current node *unless* it was re-inserted elsewhere (it is in `live`) — meaning
 * the node was moved, not deleted. This is what makes a re-order cost a single
 * move per node instead of a delete + recreate.
 *
 * @param {number[]} diff The edit script of SKIP / INSERTION / DELETION opcodes.
 * @param {(item: any, info: number) => Node} get Item-to-node accessor.
 * @param {Node} parentNode The parent whose children are mutated.
 * @param {any[]} futureNodes The future list.
 * @param {number} futureStart Inclusive start index of the future window.
 * @param {any[]} currentNodes The current list.
 * @param {number} currentStart Inclusive start index of the current window.
 * @param {number} currentLength Total length of `currentNodes` (insertion boundary).
 * @param {Node|null} before Tail insertion reference, or `null`.
 * @returns {void}
 */
const applyDiff = (
  diff,
  get,
  parentNode,
  futureNodes,
  futureStart,
  currentNodes,
  currentStart,
  currentLength,
  before
) => {
  const live = [];
  const length = diff.length;
  let currentIndex = currentStart;
  let i = 0;
  while (i < length) {
    switch (diff[i++]) {
      case SKIP:
        futureStart++;
        currentIndex++;
        break;
      case INSERTION:
        // TODO: bulk appends for sequential nodes
        live.push(futureNodes[futureStart]);
        append(
          get,
          parentNode,
          futureNodes,
          futureStart++,
          futureStart,
          currentIndex < currentLength ?
            get(currentNodes[currentIndex], 0) :
            before
        );
        break;
      case DELETION:
        currentIndex++;
        break;
    }
  }
  i = 0;
  while (i < length) {
    switch (diff[i++]) {
      case SKIP:
        currentStart++;
        break;
      case DELETION:
        // TODO: bulk removes for sequential nodes
        if (-1 < live.indexOf(currentNodes[currentStart]))
          currentStart++;
        else
          remove(
            get,
            currentNodes,
            currentStart++,
            currentStart
          );
        break;
    }
  }
};

/**
 * Binary search used by {@link HS}: return the first index `k` in
 * `ktr[1..length)` whose threshold value is greater than `j` — the position
 * that keeps the threshold array sorted when placing the old-list index `j`.
 *
 * @param {number[]} ktr The threshold array.
 * @param {number} length Exclusive upper bound of the search range.
 * @param {number} j The old-list index being placed.
 * @returns {number} The insertion index `k`.
 */
const findK = (ktr, length, j) => {
  let lo = 1;
  let hi = length;
  while (lo < hi) {
    const mid = ((lo + hi) / 2) >>> 0;
    if (j < ktr[mid])
      hi = mid;
    else
      lo = mid + 1;
  }
  return lo;
}

/**
 * General-case reconciler used by `domdiff` when none of its fast paths apply.
 * Computes an edit script with Myers' O(ND) algorithm ({@link OND}) and, if that
 * bails out for too many changes, with the Hunt-Szymanski fallback ({@link HS}),
 * then applies it via {@link applyDiff} — reusing matched nodes and moving each
 * at most once.
 *
 * @param {(item: any, info: number) => Node} get Item-to-node accessor.
 * @param {Node} parentNode The parent whose children are mutated.
 * @param {any[]} futureNodes The future list.
 * @param {number} futureStart Inclusive start index of the future window.
 * @param {number} futureEnd Exclusive end index of the future window.
 * @param {number} futureChanges Length of the future window.
 * @param {any[]} currentNodes The current list.
 * @param {number} currentStart Inclusive start index of the current window.
 * @param {number} currentEnd Exclusive end index of the current window.
 * @param {number} currentChanges Length of the current window.
 * @param {number} currentLength Total length of `currentNodes`.
 * @param {(a: any, b: any) => boolean} compare Equality test.
 * @param {Node|null} before Tail insertion reference, or `null`.
 * @returns {void}
 */
export const smartDiff = (
  get,
  parentNode,
  futureNodes,
  futureStart,
  futureEnd,
  futureChanges,
  currentNodes,
  currentStart,
  currentEnd,
  currentChanges,
  currentLength,
  compare,
  before
) => {
  applyDiff(
    OND(
      futureNodes,
      futureStart,
      futureChanges,
      currentNodes,
      currentStart,
      currentChanges,
      compare
    ) ||
    HS(
      futureNodes,
      futureStart,
      futureEnd,
      futureChanges,
      currentNodes,
      currentStart,
      currentEnd,
      currentChanges
    ),
    get,
    parentNode,
    futureNodes,
    futureStart,
    currentNodes,
    currentStart,
    currentLength,
    before
  );
};

/**
 * Detach a single node from the DOM, using its native `remove()` when available
 * and falling back to {@link dropChild}.
 * @param {Node} node The node to detach.
 * @returns {void}
 */
const drop = node => (node.remove || dropChild).call(node);

/**
 * `remove()` fallback for engines without `ChildNode.remove`: detaches `this`
 * from its `parentNode`. Invoked with `this` bound to the node being dropped.
 * @this {Node}
 * @returns {void}
 */
function dropChild() {
  const {parentNode} = this;
  /* istanbul ignore else */
  if (parentNode)
    parentNode.removeChild(this);
}
