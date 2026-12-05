# ADR 0093: Every reader and every bundle plan judges standing through one adopted set

> Status: accepted · Date: 2026-12-05 · Deciders: John Valai

## Context

An adopted bundle's standing on this machine is four answers: whether it moved since its Last-known set, its Surplus, the claims on each of its packages, and why a back-out keeps a package. Before #434 these answers were built in several places. Four callers built the adopted set's input by hand: the tracked opener, the BUNDLES tab, the doctor bundle check and `adoptedWithout`. The act side composed Moved, Surplus and keep reasons again from the primitives that the read side had already used. Each act-side call resolved every other bundle and read `state.yaml` again, so a wet `bundle update --prune` read `state.yaml` six times and resolved each other adopted bundle three times.

No test showed two of these places disagree, because they used the same primitives. The cost was in construction: each new reader had to build the input, open the state file and compose the answers again. Each of those copies could drift from the others.

The Dashboard opened the tracked view once at startup. After a bundle verb only the BUNDLES tab read again. A bundle installed from the tab added no tracked rows to the ALL tab and no pins to its update plans, and the next bundle preview resolved a set of its own.

## Decision

1. Every reader and every bundle plan judges standing (Moved, Surplus, claims and keep reasons) through one adopted set, `openAdoptedSet` in `bundles/adopted.ts`. The set resolves offline and reads `state.yaml` once. It then answers in memory.
2. A command-line run opens the set once. The Dashboard opens it once per round. A round starts at startup, after each bundle verb, and after a track or untrack. A track or untrack starts a round because the set holds the applist's literal lists, and a back-out reads its keep reasons from them. The BUNDLES tab, the ALL tab, the update plans and the bundle previews of one round read one set. The warnings still print once per run (ADR 0063): at the first open, before the Dashboard takes the screen. A later round prints nothing.
3. A bundle plan carries the set it was judged against, and apply reuses that set instead of opening another (ADR 0054). A Dashboard preview plans against its round's set, so Enter acts on the set the preview showed.
4. The set's one read of `state.yaml` is also the writers' plan-time state. On a damaged file its write accessor throws the writers' error before any probe. The read a writer makes under the State lock stays separate (ADR 0080).
5. An offline verb degrades a Dangling adopted bundle to its Last-known set (ADR 0082 decision 5). `bundle diff` is included.

This cites ADR 0054, ADR 0063, ADR 0080 and ADR 0082 decision 5, and it reopens none of them.

## Alternatives

- **A remote mode on the set.** Only the target of `bundle install` or `bundle update` may fetch (ADR 0082 decision 5). That fresh resolution enters the set through its "with-fresh" view, so the set itself never needs a mode.
- **Each plan opens its own set.** This is what the act side did before #434. It reads `state.yaml` and resolves every other bundle once per plan, and a Dashboard preview could judge a different set from the one its confirm then acts on.
- **One set for the whole Dashboard session.** It prints its warnings once and reads nothing again, but every view after a bundle verb or an applist write is stale. The ALL tab shows no new tracked rows, an update plan misses the new pins, and a back-out could remove a package the user had just tracked.
- **A round only after a bundle verb.** This is fewer opens, but the set's literal lists go stale after a track, and a back-out's keep reasons read them.

## Consequences

- Moved, Surplus, claims and keep reasons have one implementation, and its suite is `test/integration/bundles/adopted.test.ts`. A caller suite keeps one rendering case.
- A new reader opens the set through `openAdoptedSet`, or through the tracked opener or the round opener in `bundles/tracked-store.ts`. It does not build the input or read `state.yaml` itself.
- A bundle plan is larger, because it holds the set. That set is data, so the plan stays data.
- The Dashboard resolves every adopted bundle again after each bundle verb and each applist write. The resolve is offline, so this costs a state read and some files read from disk.
- `bundle diff` on a Dangling adopted bundle shows its Last-known set with no markers. With no Last-known set it shows no rows and exits 1, because `doctor` reports that case as an error.
