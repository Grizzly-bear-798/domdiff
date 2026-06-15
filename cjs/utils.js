'use strict';
const {indexOf: iOF} = require('uarray');

/**
 * Append children[start..end) into `parent` before the `before` anchor node.
 *
 * Handles `<select>` elements specially: when an appended `<option>` has the
 * `selected` property set, it adjusts `parent.selectedIndex` to point at the
 * correct option, compensating for browser auto-selection behaviour.
 *
 * @param {Function} get       `(item, info) => Node` resolver (see domdiff
 *                             `options.node`). Always called with `info = 1`
 *                             (appending).
 * @param {Node}     parent    The parent DOM element to insert into.
 * @param {Array}    children  The items array; each element is passed through
 *                             `get` to obtain the real DOM node.
 * @param {number}   start     Inclusive start index in `children`.
 * @param {number}   end       Exclusive end index in `children`.
 * @param {Node|null} before   Reference node for `insertBefore`. `null` means
 *                             append at the end.
 * @sideeffects  Inserts DOM nodes into `parent`. May mutate
 *               `parent.selectedIndex` when `parent` is a `<select>`.
 */
const append = (get, parent, children, start, end, before) => {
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
exports.append = append;

/**
 * Default comparison function: loose equality (`==`).
 * @param {*} a
 * @param {*} b
 * @returns {boolean}
 */
const eqeq = (a, b) => a == b;
exports.eqeq = eqeq;

/**
 * Default node resolver: identity function. Returns the item itself,
 * assuming items are already DOM nodes.
 * @template T
 * @param {T} O
 * @returns {T}
 */
const identity = O => O;
exports.identity = identity;

/**
 * Search for the shorter subsequence `lessNodes[lessStart..lessEnd)` as a
 * contiguous block within `moreNodes[moreStart..moreEnd)` using `compare`
 * for element equality.
 *
 * Used to detect the "simple indel" fast-path: when the shorter changed list
 * appears verbatim inside the longer one, only the items before/after the
 * match need to be inserted or removed.
 *
 * @param {Array}    moreNodes   The longer list.
 * @param {number}   moreStart   Inclusive start of the search window in `moreNodes`.
 * @param {number}   moreEnd     Exclusive end of the search window in `moreNodes`.
 * @param {Array}    lessNodes   The shorter list (the pattern to find).
 * @param {number}   lessStart   Inclusive start in `lessNodes`.
 * @param {number}   lessEnd     Exclusive end in `lessNodes`.
 * @param {Function} compare     `(a, b) => boolean` identity comparator.
 * @returns {number} The index in `moreNodes` where the match starts,
 *                   or `-1` if no contiguous match is found.
 */
const indexOf = (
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
exports.indexOf = indexOf;

/**
 * Check whether `currentNodes[currentStart..currentEnd)` is the exact
 * reverse of `futureNodes[..futureEnd)`.
 *
 * This is an O(n) short-circuit test: as soon as any pair fails to match,
 * the function returns `false`. When the lists are genuinely reversed, the
 * caller can fix the order with a single append sweep instead of running
 * a general-purpose diff.
 *
 * @param {Array}    futureNodes   The desired list.
 * @param {number}   futureEnd     Exclusive upper bound in `futureNodes`
 *                                 (iteration proceeds backwards from here).
 * @param {Array}    currentNodes  The current list.
 * @param {number}   currentStart  Inclusive lower bound in `currentNodes`.
 * @param {number}   currentEnd    Exclusive upper bound in `currentNodes`.
 * @param {Function} compare       `(a, b) => boolean` identity comparator.
 * @returns {boolean} `true` if every element matches in reverse order,
 *                    i.e. `futureEnd` reaches `0`.
 */
const isReversed = (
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
exports.isReversed = isReversed;

/**
 * Resolve the DOM node that should serve as the `insertBefore` anchor
 * after index `i` in `list`.
 *
 * - If `i < length`, returns `get(list[i], 0)` (the node at position `i`).
 * - If `i >= length` and `i > 0`, returns the `nextSibling` of the last
 *   node in the list — this handles appending after the tail.
 * - If `i === 0` and `i >= length` (empty list), returns `before` (the
 *   user-supplied anchor, possibly `null`).
 *
 * @param {Function}  get     `(item, info) => Node` resolver.
 * @param {Array}     list    Items array.
 * @param {number}    i       Index to look up.
 * @param {number}    length  `list.length`.
 * @param {Node|null} before  Fallback anchor when the list is empty.
 * @returns {Node|null} The resolved anchor node.
 */
const next = (get, list, i, length, before) => i < length ?
              get(list[i], 0) :
              (0 < i ?
                get(list[i - 1], -0).nextSibling :
                before);
exports.next = next;

/**
 * Remove children[start..end) from their parent DOM nodes.
 *
 * Each item is passed through `get(item, -1)` to obtain the DOM node, which
 * is then removed via `Node.remove()` (with a `parentNode.removeChild()`
 * fallback for environments that lack `remove`).
 *
 * @param {Function} get       `(item, info) => Node` resolver. Called with
 *                             `info = -1` (removal).
 * @param {Array}    children  The items array.
 * @param {number}   start     Inclusive start index.
 * @param {number}   end       Exclusive end index.
 * @sideeffects  Removes DOM nodes from the document.
 */
const remove = (get, children, start, end) => {
  while (start < end)
    drop(get(children[start++], -1));
};
exports.remove = remove;

// - - - - - - - - - - - - - - - - - - -
// diff related constants and utilities
// - - - - - - - - - - - - - - - - - - -

/** Diff operation codes used in the edit-script array. */
const DELETION = -1;
const INSERTION = 1;
const SKIP = 0;

/**
 * Maximum number of edit distance iterations the O(ND) algorithm will
 * attempt before giving up and falling back to the Hunt-Szymanski path.
 * Keeps worst-case DOM operations bounded.
 */
const SKIP_OND = 50;

/**
 * Simplified Hunt-Szymanski diff (LIS-based fallback).
 *
 * Computes the Longest Common Subsequence (LCS) between the future and
 * current changed regions using a patience-sorting / LIS approach, then
 * derives a minimal edit script of SKIP, INSERTION, and DELETION
 * operations from the LCS.
 *
 * This function is used as the last-resort fallback when the O(ND)
 * algorithm exceeds its iteration cap (`SKIP_OND`).
 *
 * Time complexity: O((N + M) * log(min(N, M))) where N and M are the
 * lengths of the changed regions.
 *
 * @param {Array}  futureNodes    Desired list.
 * @param {number} futureStart    Inclusive start of changed region in future.
 * @param {number} futureEnd      Exclusive end of changed region in future.
 * @param {number} futureChanges  `futureEnd - futureStart`.
 * @param {Array}  currentNodes   Current list.
 * @param {number} currentStart   Inclusive start of changed region in current.
 * @param {number} currentEnd     Exclusive end of changed region in current.
 * @param {number} currentChanges `currentEnd - currentStart`.
 * @returns {number[]} Edit script array of DELETION (-1), INSERTION (1),
 *                     and SKIP (0) codes.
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

/**
 * Myers' O(ND) diff algorithm.
 *
 * Computes the shortest edit script (SES) between two sequences by finding
 * the path with minimum edit distance D in the edit graph. Diagonals
 * represent equal elements (SKIP), horizontal edges are deletions, and
 * vertical edges are insertions.
 *
 * To avoid pathological performance on very different lists, the algorithm
 * bails out (returns `null`) when `d > SKIP_OND`, letting the caller fall
 * back to the Hunt-Szymanski algorithm.
 *
 * Time complexity: O((N + M) * D) where D is the edit distance.
 * Space complexity: O(N + M) for the wave-front vectors.
 *
 * Based on petit-dom's implementation:
 * @see https://github.com/yelouafi/petit-dom/blob/bd6f5c919b5ae5297be01612c524c40be45f14a7/src/vdom.js#L556-L561
 *
 * @param {Array}    futureNodes   Desired list.
 * @param {number}   futureStart   Inclusive start of changed region.
 * @param {number}   rows          Number of future items (`futureChanges`).
 * @param {Array}    currentNodes  Current list.
 * @param {number}   currentStart  Inclusive start of changed region.
 * @param {number}   cols          Number of current items (`currentChanges`).
 * @param {Function} compare       `(a, b) => boolean` identity comparator.
 * @returns {number[]|null} Edit script of DELETION/INSERTION/SKIP codes,
 *                          or `null` if the algorithm exceeded SKIP_OND.
 */
// this is pretty much the same petit-dom code without the delete map part
// https://github.com/yelouafi/petit-dom/blob/bd6f5c919b5ae5297be01612c524c40be45f14a7/src/vdom.js#L556-L561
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
 * Apply an edit script (produced by OND or HS) to the DOM.
 *
 * The operation is performed in two passes:
 *   1. **Insert pass**: walk the script, inserting new nodes at their
 *      correct positions and recording them in a `live` set. SKIP advances
 *      both pointers; INSERTION inserts and advances the future pointer;
 *      DELETION only advances the current pointer.
 *   2. **Remove pass**: walk the script again, removing old nodes that are
 *      *not* in the `live` set (i.e. they were not re-inserted as a moved
 *      node). SKIP advances the current pointer; DELETION removes unless
 *      the node is in `live`.
 *
 * The two-pass approach ensures that moved nodes are inserted at their new
 * position before being removed from their old position, avoiding a gap.
 *
 * @param {number[]} diff          Edit script from OND or HS.
 * @param {Function} get           `(item, info) => Node` resolver.
 * @param {Node}     parentNode    DOM parent whose children are reconciled.
 * @param {Array}    futureNodes   Desired items.
 * @param {number}   futureStart   Start of the changed region in future.
 * @param {Array}    currentNodes  Current items.
 * @param {number}   currentStart  Start of the changed region in current.
 * @param {number}   currentLength Total length of `currentNodes` (used to
 *                                 determine the insert-before anchor).
 * @param {Node|null} before       Anchor node for insertions at the tail.
 * @sideeffects  Mutates `parentNode`'s children via insertBefore/removeChild.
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
 * Binary search for the insertion position of `j` within the threshold
 * array `ktr[1..length)`.
 *
 * Used by the Hunt-Szymanski algorithm to maintain the LIS (Longest
 * Increasing Subsequence) invariant: finds the smallest index `k` such
 * that `ktr[k] > j`.
 *
 * @param {number[]} ktr     Threshold array, sorted in ascending order.
 * @param {number}   length  Upper bound of the search range.
 * @param {number}   j       Value to locate.
 * @returns {number} The index `lo` where `j` should be placed.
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
 * Orchestrate the general-purpose diff: try O(ND) first, fall back to HS.
 *
 * Calls Myers' O(ND) algorithm on the changed regions. If it returns
 * `null` (edit distance exceeded `SKIP_OND`), falls back to the
 * Hunt-Szymanski LIS algorithm. The resulting edit script is then
 * applied to the DOM via `applyDiff`.
 *
 * @param {Function} get            `(item, info) => Node` resolver.
 * @param {Node}     parentNode     DOM parent to reconcile.
 * @param {Array}    futureNodes    Desired items.
 * @param {number}   futureStart    Start of changed region in future.
 * @param {number}   futureEnd      End of changed region in future.
 * @param {number}   futureChanges  `futureEnd - futureStart`.
 * @param {Array}    currentNodes   Current items.
 * @param {number}   currentStart   Start of changed region in current.
 * @param {number}   currentEnd     End of changed region in current.
 * @param {number}   currentChanges `currentEnd - currentStart`.
 * @param {number}   currentLength  Total length of `currentNodes`.
 * @param {Function} compare        `(a, b) => boolean` identity comparator.
 * @param {Node|null} before        Anchor node for tail insertions.
 * @sideeffects  Mutates `parentNode`'s children.
 */
const smartDiff = (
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
exports.smartDiff = smartDiff;

/**
 * Remove a single DOM node from its parent.
 * Prefers `Node.remove()` when available; falls back to
 * `parentNode.removeChild(this)` for legacy environments (e.g. IE8).
 * @param {Node} node
 */
const drop = node => (node.remove || dropChild).call(node);

/**
 * Legacy fallback for `drop`: uses `parentNode.removeChild`.
 * Bound via `.call(node)` so `this` refers to the node being removed.
 */
function dropChild() {
  const {parentNode} = this;
  /* istanbul ignore else */
  if (parentNode)
    parentNode.removeChild(this);
}
