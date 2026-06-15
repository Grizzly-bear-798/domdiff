'use strict';
/*! (c) 2018 Andrea Giammarchi (ISC) */

const {
  eqeq, identity, indexOf, isReversed, next, append, remove, smartDiff
} = require('./utils.js');

/**
 * Reconcile a parent element's child nodes from a current list to a future
 * list, applying the minimum set of DOM mutations required.
 *
 * The algorithm proceeds through several escalating strategies:
 *   1. Skip identical prefixes and suffixes (common-prefix / common-suffix).
 *   2. Handle pure insertions or pure removals in a single pass.
 *   3. Detect sub-sequence containment (one list is a contiguous subsequence
 *      of the other) and only insert/remove the delta.
 *   4. Handle 1-to-many or many-to-1 replacements directly.
 *   5. Check for a fully reversed list and re-insert in one sweep.
 *   6. Fall through to an O(ND) diff (Myers' algorithm, capped at 50 edits)
 *      or, as a last resort, a simplified Hunt-Szymanski (LIS-based) diff.
 *
 * @param {Node} parentNode  The DOM element whose children will be mutated.
 * @param {Array} currentNodes  Array of items/nodes currently in the list.
 * @param {Array} futureNodes   Array of items/nodes representing the desired
 *                              state. This same array reference is returned.
 * @param {Object}  [options]           Optional configuration.
 * @param {Node}    [options.before]    A reference child node before which all
 *                                      new nodes should be inserted. When
 *                                      `null` or omitted, nodes are appended
 *                                      at the end.
 * @param {Function} [options.compare]  `(a, b) => boolean` — identity
 *                                      comparison function used to decide
 *                                      whether two items represent the same
 *                                      node. Defaults to loose equality (`==`).
 * @param {Function} [options.node]     `(item, info) => Node` — callback that
 *                                      resolves an item to the actual DOM node
 *                                      to be inserted/removed. `info` values:
 *                                        `1`  = appending
 *                                        `0`  = used as insert-before reference
 *                                       `-0`  = used as insert-after reference
 *                                       `-1`  = being removed
 *                                      Defaults to the identity function.
 * @returns {Array} The `futureNodes` array, unchanged by reference, suitable
 *                  for use as `currentNodes` in the next diff call.
 * @sideeffects  Mutates `parentNode`'s children via `insertBefore` /
 *               `removeChild` / `Node.remove()`. The `options.node` callback
 *               is invoked for every DOM operation.
 */
const domdiff = (
  parentNode,     // where changes happen
  currentNodes,   // Array of current items/nodes
  futureNodes,    // Array of future items/nodes
  options         // optional object with one of the following properties
                  //  before: domNode
                  //  compare(generic, generic) => true if same generic
                  //  node(generic) => Node
) => {
  if (!options)
    options = {};

  const compare = options.compare || eqeq;
  const get = options.node || identity;
  const before = options.before == null ? null : get(options.before, 0);

  const currentLength = currentNodes.length;
  let currentEnd = currentLength;
  let currentStart = 0;

  let futureEnd = futureNodes.length;
  let futureStart = 0;

  // Strip common prefix: advance both pointers while leading items match.
  // This is O(min(n,m)) and avoids all DOM work for the shared head.
  while (
    currentStart < currentEnd &&
    futureStart < futureEnd &&
    compare(currentNodes[currentStart], futureNodes[futureStart])
  ) {
    currentStart++;
    futureStart++;
  }

  // Strip common suffix: shrink both ranges while trailing items match.
  // After both strips, [currentStart, currentEnd) and [futureStart, futureEnd)
  // contain only the changed region.
  while (
    currentStart < currentEnd &&
    futureStart < futureEnd &&
    compare(currentNodes[currentEnd - 1], futureNodes[futureEnd - 1])
  ) {
    currentEnd--;
    futureEnd--;
  }

  const currentSame = currentStart === currentEnd;
  const futureSame = futureStart === futureEnd;

  // Both ranges are empty after stripping: lists are identical, nothing to do.
  if (currentSame && futureSame)
    return futureNodes;

  // Current range is empty but future has items: pure insertion.
  // Insert future[futureStart..futureEnd) before the appropriate anchor.
  if (currentSame && futureStart < futureEnd) {
    append(
      get,
      parentNode,
      futureNodes,
      futureStart,
      futureEnd,
      next(get, currentNodes, currentStart, currentLength, before)
    );
    return futureNodes;
  }

  // Future range is empty but current has items: pure removal.
  // Remove current[currentStart..currentEnd) from the DOM.
  if (futureSame && currentStart < currentEnd) {
    remove(
      get,
      currentNodes,
      currentStart,
      currentEnd
    );
    return futureNodes;
  }

  const currentChanges = currentEnd - currentStart;
  const futureChanges = futureEnd - futureStart;
  let i = -1;

  // Simple indel check: if the shorter changed range is a contiguous
  // subsequence of the longer one, we only need to insert/remove the delta.
  // "Inner diff" when future is longer (items inserted around a subsequence);
  // "Outer diff" when current is longer (items removed from around a subsequence).
  if (currentChanges < futureChanges) {
    i = indexOf(
      futureNodes,
      futureStart,
      futureEnd,
      currentNodes,
      currentStart,
      currentEnd,
      compare
    );
    // inner diff
    if (-1 < i) {
      append(
        get,
        parentNode,
        futureNodes,
        futureStart,
        i,
        get(currentNodes[currentStart], 0)
      );
      append(
        get,
        parentNode,
        futureNodes,
        i + currentChanges,
        futureEnd,
        next(get, currentNodes, currentEnd, currentLength, before)
      );
      return futureNodes;
    }
  }
  /* istanbul ignore else */
  else if (futureChanges < currentChanges) {
    i = indexOf(
      currentNodes,
      currentStart,
      currentEnd,
      futureNodes,
      futureStart,
      futureEnd,
      compare
    );
    // outer diff
    if (-1 < i) {
      remove(
        get,
        currentNodes,
        currentStart,
        i
      );
      remove(
        get,
        currentNodes,
        i + futureChanges,
        currentEnd
      );
      return futureNodes;
    }
  }

  // Handle 1-to-many or many-to-1 replacements: when one side has fewer
  // than 2 items, we can simply append the new items then remove the old
  // ones — no fancy diff needed.
  /* istanbul ignore else */
  if ((currentChanges < 2 || futureChanges < 2)) {
    append(
      get,
      parentNode,
      futureNodes,
      futureStart,
      futureEnd,
      get(currentNodes[currentStart], 0)
    );
    remove(
      get,
      currentNodes,
      currentStart,
      currentEnd
    );
    return futureNodes;
  }

  // the half match diff part has been skipped in petit-dom
  // https://github.com/yelouafi/petit-dom/blob/bd6f5c919b5ae5297be01612c524c40be45f14a7/src/vdom.js#L391-L397
  // accordingly, I think it's safe to skip in here too
  // if one day it'll come out like the speediest thing ever to do
  // then I might add it in here too

  // Before invoking a full diff algorithm, check if the changed region is
  // simply a complete reversal. This is O(n) to detect and O(n) DOM ops to
  // fix by re-appending, which is cheaper than any general-purpose diff.
  if (
    currentChanges === futureChanges &&
    isReversed(
      futureNodes,
      futureEnd,
      currentNodes,
      currentStart,
      currentEnd,
      compare
    )
  ) {
    append(
      get,
      parentNode,
      futureNodes,
      futureStart,
      futureEnd,
      next(get, currentNodes, currentEnd, currentLength, before)
    );
    return futureNodes;
  }

  // Last resort: run a general-purpose diff algorithm.
  // smartDiff tries O(ND) (Myers) first (capped at 50 edits to avoid
  // pathological cases), then falls back to a simplified Hunt-Szymanski
  // (LIS-based) algorithm that always produces a valid result.
  smartDiff(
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
  );

  return futureNodes;
};

Object.defineProperty(exports, '__esModule', {value: true}).default = domdiff;
