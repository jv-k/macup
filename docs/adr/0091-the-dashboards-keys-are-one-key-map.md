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

## Amendment: typing filters, and every shortcut moves to Alt (2026-12-06, #558)

The owner decided that typing on a table filters it at once. A shortcut on a bare letter would
eat the letter the filter needs, so every shortcut moved to Alt with the letter it had: `alt+u`
updates, `alt+U` updates all, `alt+1` to `alt+9` open a tab, `alt+?` opens the help and `alt+q`
quits. The key map stays the one table of keys, and the routing, the hint line, the help and the
Alt key caps of #535 all read it.

- On a package table, the ALL tab and the bundle table, a key that types one character, with no
  Alt, Ctrl or Super, adds it to the filter, and Backspace takes one off. Nothing opens the filter
  first, so the filter layer is gone and `/` is a character of the filter. `j`, `k`, `g` and `G`
  type there too, and only the keys that type nothing stay bare: the arrows, Enter, Escape, Tab,
  Shift-Tab, Space, PgUp, PgDn, Home, End and Backspace.
- A modal layer takes no filter text, so its keys stay bare: a window's `q`, `r`, `y`, `g` and
  `G`, the Actions menu's entry keys, a dialog's `y` and `n` and a preview's `y`. Alt with one of
  them acts as the bare key, so each `alt+` key the help lists works everywhere.
- Escape steps back one layer at a time: it closes the window or menu on top, gives back the
  drawer's scroll keys or leaves an open bundle, then clears the filter, then the marks, then
  quits. A `back` layer under every tab holds the last two steps. Ctrl-C quits from any view.
- A click on a hint, a button or a top bar button sends Alt with its key, so it routes as the
  key does.
- macOS Terminal.app and iTerm2 type a character for Option with a key unless Option is set to
  act as Meta. The Help window and the docs' Dashboard page name the setting for each. A terminal
  that speaks the kitty keyboard protocol reports Alt by itself.

Alternatives: a filter opened by `/`, as before, keeps one key for the filter but makes every
search two steps, which the owner ruled out. Ctrl as the modifier collides with the terminal's own
chords (Ctrl-C, Ctrl-Z, Ctrl-S), and Command is the terminal app's own on macOS.

Consequences: the hint line's caps are wider, so a narrow line drops more hints, and `alt+? Help`
and `alt+q Quit` need 25 columns. A Mac user on Terminal.app or iTerm2 has to change one setting
before the shortcuts work.
