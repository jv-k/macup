# ADR 0091: The Dashboard's keys are one key map

> Status: accepted · Date: 2026-12-04 · Deciders: John Valai

## Context

The Dashboard's key precedence lived in one `useKeyboard` handler of about 130 lines in
`app.tsx`. The hint line and the help restated it by hand: a ternary that picked the hint line,
`keyHints`, five `*_HINTS` constants, `bundleHints`, `previewHints` and `HELP_GROUPS`. Nothing
checked them against the handler, and they drifted:

- While a verb ran, the table's hint line offered `space`, `u`, `U`, `i`, `t`, `s` and `r`, which
  the handler dropped.
- `q` quit during an untrack's confirmation, and `o` acted on the doctor tab, but neither hint
  line showed them.
- The doctor tab offered `r Run again` while its checks ran, and the handler ignored `r` then.
- The help listed `enter` twice and had no `y` row.

Every list sat in a `.tsx` file that imports OpenTUI, so vitest could not reach it (ADR 0066), and
no test reached `keyHints` or the `*_HINTS` constants.

ADR 0059 met the same problem for the command line's surface and chose one data module that every
renderer projects from over a test that checks hand-kept copies against each other. ADR 0064's
amendment "the key map for the full list and the filter" fixed which keys the table answers to.

## Decision

**`src/dashboard/keymap.ts` is the one place where a Dashboard key, its hint and its help row are
written.** The key handling, the hint line and the help read it.

- The interface is three functions. `route(mode, key)` returns what the key does as an action,
  `hints(mode)` gives the mode's hint line, and `helpGroups()` gives the help's rows. The module
  imports nothing from OpenTUI, so vitest tests it at that interface.
- The mode is plain data that `app.tsx` builds each render from the state it keeps: the open modal,
  the drawer, the tab and whether a verb runs. The key map keeps no state, and it owns no row
  budgets. The body and the table's rule title stay in `app.tsx`.
- The router is pure. The React hooks keep their state, including the round counters that drop a
  stale answer and the refs that let a second key in one frame see the first key's result. One
  dispatcher in `app.tsx` carries out each action.
- Behind the interface the keys sit in a stack of layers. A modal layer holds every key it does not
  take: the search overlay, a bundle's preview, an untrack's confirmation, the filter being typed
  and the help. A layer that passes keys through lets the ones it does not take reach the layer
  below: the drawer while it has the scroll keys. Ctrl-C sits above every layer and always quits.
- A binding holds its keys under one cap, as `↑↓` covers the arrows and `j` and `k`, a liveness
  test, an action, a hint word with a drop rank, and a help row in a help group. A hint word may
  read the mode, as `t` says Track or Untrack.
- **A hint names only a key that acts in the current mode, and a running verb hides the verb
  keys.** The running gate is part of the liveness test of each verb key, so the key does nothing
  and its hint goes in the same step.
- Bindings that do the same thing in several places share one help row.

The move lands in three steps (#439). The first puts the global keys and the table layer in the
key map. The second adds the filter, confirm, help, drawer and doctor layers and derives the help.
The third adds the bundles, preview and overlay layers and leaves the handler as `route` and the
dispatcher. Until a layer moves, `route` answers nothing for its keys and the handler's own branch
takes them, in the same precedence as before.

## Alternatives

- **Keep the hand-kept lists and add a drift test.** ADR 0059 rejected the same for the command
  line. A drift test finds a mismatch after someone writes it, and each new key is still written
  in three places.
- **A wide input model that also picks the body and the rule title.** That model would have to know
  the row budgets and the drawing, which the key map does not need, and its interface would grow
  with every view.
- **One reducer for all the Dashboard's state.** It would move the hooks' stale-answer counters and
  latest-value refs into one place that every key passes through, which is a rewrite of state that
  works for no gain in the key rules.
- **A modal drawer.** While the drawer has the scroll keys, `u`, `tab` and the other keys still act
  on the table today. A modal drawer would take them away.

## Consequences

- A new key, or a change to when a key acts, is one binding in `keymap.ts`. Its hint and its help
  row change with it.
- A vitest sweep over a hand-written list of modes and the finite key set checks that every key a
  hint names acts in its mode, and that every key that acts has a help row. The bun gallery stays
  the drawing check, and bun keeps one key path per layer.
- The hint line shows fewer keys while a verb runs.
- The pager's `PAGER_HINTS` and its key loop stay outside the key map. They share only
  `ui/hints.ts` and the scroll keys of `ui/scroll-keys.ts`.
