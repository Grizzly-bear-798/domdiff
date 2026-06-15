# Algorithm

domdiff reconciles two flat lists of DOM child nodes — a *current* list and a
*future* list — by applying the minimum set of DOM mutations required to
transform one into the other. It does **not** use a virtual DOM; it operates
directly on real DOM nodes (or arbitrary items resolved to nodes via the
`options.node` callback).

The algorithm is a cascade of increasingly sophisticated strategies. Each
strategy either handles the diff completely and returns early, or defers to
the next strategy for harder cases.


## 1. Common Prefix and Suffix

The first step strips away identical leading and trailing items:

```
current:  [a, b, X, Y, Z, c, d]
future:   [a, b, P, Q, c, d]
                ^^^^^^
                changed region
```

Two linear scans advance `currentStart`/`futureStart` forward while items
match, and shrink `currentEnd`/`futureEnd` backward while trailing items
match. After stripping, only the *changed region* remains:

```
current changed:  [X, Y, Z]
future changed:   [P, Q]
```

This is **O(min(N, M))** and requires zero DOM operations for the shared
portions. In practice, many UI updates differ only in a small interior
region, so this fast path handles a large fraction of real-world diffs.


## 2. Identity Fast Paths

After stripping, three trivial cases are checked:

| Condition | Meaning | DOM Action |
|-----------|---------|------------|
| Both ranges empty | Lists are identical | None |
| Current range empty | Pure insertion | `insertBefore` each future item |
| Future range empty | Pure removal | `removeChild` / `Node.remove()` each current item |

Each runs in **O(K)** where K is the number of items to insert or remove.


## 3. Subsequence Containment (Simple Indels)

When one changed range is shorter than the other, domdiff checks whether the
shorter range appears as a **contiguous subsequence** of the longer one. This
is done by a sliding-window linear scan (`indexOf` utility).

**Inner diff** (future is longer — items were inserted around a preserved
block):

```
current changed:     [b, c, d]
future changed:   [a, b, c, d, e, f]
                       ^^^^^^^^^^
                       matched subsequence
```

Only `a` (before) and `e, f` (after) need to be inserted.

**Outer diff** (current is longer — items were removed from around a
preserved block):

```
current changed:  [a, b, c, d, e, f]
future changed:      [b, c, d]
```

Only `a` (before) and `e, f` (after) need to be removed.

When the match succeeds, this is **O(K)** DOM operations where K is the
number of items that differ, and no general-purpose diff is invoked.


## 4. 1-to-Many / Many-to-1 Replacement

If either the current or future changed region has fewer than 2 items, the
algorithm takes a shortcut: it appends all future items before the first
current item, then removes all current items.

```
current changed:  [X]            future changed:  [a, b, c]
```

Result: insert `a, b, c` before `X`, then remove `X`. This is **O(N + M)**
but avoids the overhead of a full diff when the change is a wholesale
replacement.


## 5. Reversed List Detection

Before invoking a general-purpose algorithm, domdiff checks whether the
changed region is a **complete reversal**. The `isReversed` utility compares
`current[start]` with `future[end-1]`, walking inward:

```
current changed:  [a, b, c, d, e]
future changed:   [e, d, c, b, a]
```

If every pair matches, all future items are appended after the current tail.
Because the DOM automatically moves a node when it is re-inserted, this
effectively reverses the list in **O(K)** `insertBefore` calls.

This check bails out on the first mismatch, so it is effectively free when
the list is not reversed.


## 6. General-Purpose Diff (smartDiff)

When none of the fast paths apply, the algorithm enters the general-purpose
diff phase. This is a two-tier system:

### 6a. Myers' O(ND) Algorithm

The primary algorithm is an implementation of
[Myers' O(ND) diff](http://www.xmailserver.org/diff2.pdf), the same algorithm
used by GNU `diff` and Git. It models the problem as finding the shortest
path in an edit graph:

- **Diagonal edges** (free): matching items — recorded as `SKIP`
- **Horizontal edges** (cost 1): item removed from current — `DELETION`
- **Vertical edges** (cost 1): item inserted from future — `INSERTION`

The algorithm expands outward in waves (`d = 0, 1, 2, ...`) until it reaches
the bottom-right corner of the edit graph. The first `d` that succeeds is the
minimum edit distance.

**Iteration cap**: to prevent pathological performance, if `d > 50`
(`SKIP_OND`), the algorithm bails out and returns `null`, handing off to the
fallback.

**Time complexity**: O((N + M) * D) where D is the edit distance.
**Space complexity**: O(N + M).

### 6b. Hunt-Szymanski Fallback (LIS-Based)

When O(ND) bails out, domdiff falls back to a simplified
[Hunt-Szymanski algorithm](https://en.wikipedia.org/wiki/Hunt%E2%80%93Szymanski_algorithm).
This approach:

1. Finds the **Longest Common Subsequence** (LCS) between the two changed
   regions using a patience-sorting / LIS technique with binary search
   (`findK`).
2. Derives the edit script from the LCS: matched items are `SKIP`, unmatched
   future items are `INSERTION`, unmatched current items are `DELETION`.

**Time complexity**: O((N + M) * log(min(N, M))).
**Space complexity**: O(N + M).

This is slower than O(ND) for small D but always terminates and always
produces a correct result.


## 7. Applying the Edit Script

The edit script (array of `SKIP`, `INSERTION`, `DELETION` codes) is applied
to the DOM in **two passes** by `applyDiff`:

### Pass 1 — Insertions

Walk the script forward:

- `SKIP`: advance both future and current pointers.
- `INSERTION`: insert the future node before the current anchor, and record
  the future item in a `live` set. Advance the future pointer.
- `DELETION`: advance the current pointer only.

### Pass 2 — Removals

Walk the script again:

- `SKIP`: advance the current pointer.
- `DELETION`: if the current item is in the `live` set, skip it (it was moved,
  not removed). Otherwise, remove it from the DOM.

The two-pass approach ensures that **moved nodes** are inserted at their new
position *before* being removed from their old position. Without this, a node
could be removed first, leaving a gap, and then re-inserted — causing a visual
flicker and an extra reflow.


## 8. Minimizing Node Moves

domdiff minimizes DOM mutations through several mechanisms:

1. **Prefix/suffix stripping** avoids touching unchanged nodes entirely.
2. **Subsequence containment** detects when a block of nodes is preserved
   and only mutates the delta.
3. **Reversal detection** handles the common "sort reversed" case with a
   single sweep of re-insertions.
4. **The edit script** from O(ND) or HS encodes the *shortest* edit sequence,
   so the number of insert + remove operations is mathematically minimal.
5. **Two-pass application** ensures moved nodes are repositioned via a single
   `insertBefore` (which implicitly removes from the old position) rather than
   an explicit remove + insert pair.


## Complexity Summary

| Strategy | Time | DOM Ops | When Triggered |
|----------|------|---------|----------------|
| Prefix/suffix strip | O(min(N,M)) | 0 | Always (first step) |
| Identical lists | O(1) | 0 | Both ranges empty |
| Pure insert/remove | O(K) | K | One range empty |
| Subsequence match | O(N+M) | K (delta) | Shorter is contiguous in longer |
| 1-to-many / many-to-1 | O(N+M) | N+M | One side has < 2 items |
| Reversal | O(K) | K | Lists are exact reverse |
| O(ND) Myers | O((N+M)*D) | D | General case, D <= 50 |
| Hunt-Szymanski | O((N+M)*log(min)) | <= N+M | Fallback when D > 50 |

Where N = current changed length, M = future changed length, K = number of
changed items, D = edit distance.


## Edge Cases

### Empty Lists

- `domdiff(parent, [], [a, b, c])` — pure insertion: all future nodes are
  appended.
- `domdiff(parent, [a, b, c], [])` — pure removal: all current nodes are
  removed.
- `domdiff(parent, [], [])` — no-op: returns immediately.

### Full Replacement

When every item changes (e.g. `[a, b, c]` to `[x, y, z]`), the prefix/suffix
strips find nothing, the subsequence check fails, and the algorithm falls
through to either the 1-to-many shortcut (if one side has < 2 items) or the
general-purpose diff. The result is: insert all new items, then remove all old
items.

### Pure Reorder

When the same items appear in a different order (e.g. `[a, b, c, d, e]` to
`[e, d, c, b, a]`):

- If it's a complete reversal, the reversal fast path handles it in O(K).
- Otherwise, the O(ND) algorithm computes the minimum edit script. Since all
  items are shared, the script consists entirely of moves (insert at new
  position + skip at old position), and the two-pass application ensures each
  node is touched exactly once.

### Large Lists with Small Changes

When only a few items in a large list change, the prefix/suffix stripping
reduces the problem to a small changed region. The O(ND) algorithm then
operates only on that small region, making the effective cost proportional
to the *change size*, not the *list size*.
