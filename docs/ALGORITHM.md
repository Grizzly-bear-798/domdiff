# domdiff — How the diff works

`domdiff` reconciles the children of a parent node from a **current** list to a
**future** list, performing the minimal set of DOM insertions, removals, and
moves. It is a vDOM-less port of the [petit-dom](https://github.com/yelouafi/petit-dom)
diffing logic.

The design philosophy is *cheapest-first*: a chain of fast paths handles the
common, inexpensive shapes of change (nothing changed, append, remove, a single
contiguous insertion/removal, a whole-list reversal), and only when none of
those apply does it fall back to a general sequence diff.

---

## 1. Inputs and the mental model

```js
futureNodes = domdiff(parentNode, currentNodes, futureNodes, options);
```

- **`parentNode`** — the DOM node whose children are mutated in place.
- **`currentNodes`** — the list currently reflected in `parentNode`.
- **`futureNodes`** — the list to reflect afterwards (also the return value).
- **`options`** (all optional):
  - **`before`** — an existing child used as the tail insertion reference; nodes
    appended at the end are inserted before it (defaults to "append at the end").
  - **`compare(a, b)`** — decides whether a current and a future item are "the
    same" (defaults to loose equality `a == b`).
  - **`node(item, info)`** — maps a generic item to the DOM node to operate on
    (defaults to identity). It is called once per DOM operation with an `info`
    hint so callers can wrap items, run lifecycle callbacks, etc.:

    | `info` | meaning |
    | -----: | ------- |
    |   `1`  | the item is being inserted / appended |
    |   `0`  | the item is used as an insert-_before_ reference |
    |  `-0`  | the item is used as an insert-_after_ reference (its `nextSibling`) |
    |  `-1`  | the item is being removed |

> Items must **not** be `null`/`undefined`.

Internally the algorithm keeps four cursors and narrows them down to a single
**changed window** on each side:

- `currentStart … currentEnd` over `currentNodes`
- `futureStart … futureEnd` over `futureNodes`

Everything outside those cursors is already correct and is never touched.

---

## 2. The reconciliation pipeline

`domdiff` (in [`esm/index.js`](../esm/index.js)) tries the following strategies
in order and returns as soon as one applies.

### 2.1 Common prefix and suffix — the identical head/tail fast path

Two loops (`// common prefix` and `// common suffix`) advance `currentStart`/
`futureStart` and rewind `currentEnd`/`futureEnd` while the items at the matching
ends compare equal:

```
current:  A B C   X Y   D E
future:   A B C   Z     D E
          └prefix┘       └suffix┘   ← trimmed away, never touched
                  └ changed window ┘
```

This is the key optimization for the overwhelmingly common case where only a
slice in the middle (or one end) changed. Cost is `O(P + S)` where `P`/`S` are
the shared prefix/suffix lengths.

After trimming, two flags drive the branches below:
`currentSame = currentStart === currentEnd` (the current window is empty) and
`futureSame = futureStart === futureEnd` (the future window is empty).

### 2.2 Same list

`// same list` — both windows are empty: the lists were identical (or differed
only at the trimmed ends). Return `futureNodes` with **zero** DOM operations.

### 2.3 Add-only (append boundary)

`// only stuff to add` — the current window is empty but the future window is
not: every remaining future item is new. They are inserted with `append` before
the reference returned by `next(...)` (the node that follows the prefix, or
`before`). Cost `O(f)` where `f` is the future-window length.

### 2.4 Remove-only (remove boundary)

`// only stuff to remove` — the future window is empty but the current window is
not: every remaining current node is gone and is detached with `remove`. Cost
`O(c)` where `c` is the current-window length.

### 2.5 Simple sub-sequence insertions / removals

`// 2 simple indels` — when one window is a **contiguous sub-sequence** of the
other, located with `indexOf`:

- **Inner diff** (`currentChanges < futureChanges`, current block sits inside the
  future block at index `i`): the shared block stays in place; the future items
  *before* it (`futureStart … i`) and *after* it (`i + currentChanges … futureEnd`)
  are appended.

  ```
  current:        C D
  future:   A B   C D   E F
            └ins┘ └keep┘ └ins┘
  ```

- **Outer diff** (`futureChanges < currentChanges`, future block sits inside the
  current block at index `i`): the matched current nodes stay; the current nodes
  *before* (`currentStart … i`) and *after* (`i + futureChanges … currentEnd`)
  are removed.

`indexOf` is a forward, **non-backtracking** scan (after a partial match fails it
resumes past the last compared position). It is close to linear but may report
"not found" even when a contiguous match technically exists; in that case the
pipeline simply continues to the next strategy.

### 2.6 One-to-many / many-to-one replacement

`// common case with one replacement for many nodes` — when either window has
fewer than two items, the whole future window is appended at the position of the
first current node and the whole current window is removed. This covers "one
node replaced by many" and "many nodes replaced by one".

### 2.7 Fast reversed-list swap

When both windows have **equal length** and `isReversed` confirms the current
window is the exact reverse of the future window, a single re-append of the
future window (inserted before the node that follows the current window) flips
the order — no per-node diff required. `isReversed` only reports a reversal when
its backward cursor unwinds to `0`, i.e. typically when the whole (post-trim)
list order is flipped; interior reversals fall through to the general diff.

> The petit-dom "half match" optimization is intentionally **skipped** here (see
> the comment in `esm/index.js`); it can be revisited if it ever proves worthwhile.

### 2.8 General diff (last resort) — `smartDiff`

When nothing above applies, `smartDiff` (in [`esm/utils.js`](../esm/utils.js))
computes an edit script and applies it:

1. **Myers' O(ND)** (`OND`) is tried first — it produces a minimal edit script.
   To bound cost on large, messy changes it gives up (returns `null`) once the
   edit distance `d` exceeds `SKIP_OND` (**50**).
2. **Hunt–Szymanski** (`HS`) is the fallback when `OND` bails out. It builds a
   longest common subsequence using a patience-sorting threshold array plus a
   binary search (`findK`).
3. **`applyDiff`** consumes either script (a sequence of `SKIP` / `INSERTION` /
   `DELETION` opcodes) and mutates the DOM.

---

## 3. How node moves are minimized

Two mechanisms keep DOM churn low:

1. **Trimming + fast paths** mean most edits never reach the general diff at all,
   and the parts of the list that did not change are never touched.

2. **The `live` set in `applyDiff`** turns "delete here + recreate there" into a
   single move. `applyDiff` walks the edit script twice:
   - **Pass 1** performs every `INSERTION` at its target position and records the
     inserted items in a `live` array. `SKIP`/`DELETION` only advance cursors.
   - **Pass 2** processes each `DELETION`, but **skips removal** if that node is
     in `live` (it was re-inserted elsewhere) — so the node was *moved*, not
     deleted and rebuilt.

   Net effect: a node common to both lists is reused; a node that changed
   position is moved **at most once**; a node that stayed put is never touched.

---

## 4. Time and space complexity

Let `n = currentNodes.length`, `m = futureNodes.length`, `c`/`f` the
current/future window sizes after trimming, `P`/`S` the shared prefix/suffix
lengths, and `D` the edit distance.

| Scenario | Work |
| --- | --- |
| Identical lists | `O(n)` prefix scan, **no** DOM ops |
| Only the head/tail differs | `O(P + S)` trim, then `O(window)` |
| Pure append / pure remove | `O(f)` / `O(c)` |
| Contiguous sub-sequence insert/remove | `~O(c)`/`~O(f)` typical, `O(c·f)` worst (the `indexOf` scan) |
| One-to-many / many-to-one | `O(c + f)` |
| Whole-list reversal | `O(n)` |
| General reorder, `D ≤ 50` (Myers `OND`) | `~O((c + f) · D)` time, `O(D²)` space |
| General reorder, `OND` bailed (`HS` fallback) | up to `O(c · f)` |

In short: the common, cheap transformations run in linear time, while the worst
case is bounded by the general diff at roughly `O(n · m)`. Regardless of path,
the resulting DOM mutations stay minimal — matched nodes are reused and each is
moved at most once.

---

## 5. Edge cases

- **Empty current list → all new** (`currentNodes = []`): the current window is
  empty, so the **add-only** branch inserts every future node (`O(m)`). If the
  future list is also empty, the **same-list** branch returns immediately with no
  DOM ops.
- **Empty future list → all delete** (`futureNodes = []`): the **remove-only**
  branch detaches every current node (`O(n)`).
- **Full replacement** (two non-empty lists that share nothing, each with ≥ 2
  items): no prefix/suffix is trimmed, `indexOf` finds no sub-sequence, and the
  lists are not a reversal, so `smartDiff` emits an all-`DELETION` + all-
  `INSERTION` script — every current node is removed and every future node is
  inserted. If one side has only a single item, the **one-to-many / many-to-one**
  branch handles it first.
- **Pure reorder**: a clean reversal takes the **reversed-swap** fast path (one
  re-append); any other permutation goes through `smartDiff`, which moves each
  shared node at most once via the `live` set.
- **`null` / `undefined` items**: unsupported by design (a v2 breaking change).

---

## 6. Source map

| File | Responsibility |
| --- | --- |
| [`esm/index.js`](../esm/index.js) | The strategy pipeline — the default-exported `domdiff` function and §2's fast paths. |
| [`esm/utils.js`](../esm/utils.js) | DOM helpers (`append`, `remove`, `next`, `indexOf`, `isReversed`, `eqeq`, `identity`) and the general diff: `smartDiff` → `OND` (Myers) / `HS` (Hunt–Szymanski) → `applyDiff`. |

Derived from the diffing logic in
[petit-dom](https://github.com/yelouafi/petit-dom).
