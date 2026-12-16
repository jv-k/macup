# ADR 0108: The shortcuts bar leaves out keys a cap shows

> Status: accepted · Date: 2026-12-16 · Deciders: John Valai

## Context

The Dashboard's shortcuts bar named every live key. With Alt held, each
Actions button, Display control, top bar window and the INFO and BUNDLES tabs
also show their key as a cap on the control. So the bar said `alt+u Update`
under the Update button, and `alt+D Doctor` under the Doctor button that showed
`D`. The polish rounds set the rule that one screen says each thing once. The
repeats also pushed keys that nothing else shows, such as `alt+c Theme`, off a
narrow bar.

## Decision

With no window, menu or overlay open, `hints()` in
`apps/cli/src/dashboard/keymap.ts` leaves out each key in `CAPPED_KEYS`: the
keys a held Alt shows as caps on a control. The bar keeps the keys that no
control shows: the cursor and filter keys, `alt+c` Theme, `alt+s` Search,
`alt+r` Check (Rescan has no cap), `alt+o` Output and `alt+q` Quit (the close
button has no cap). A window, menu or overlay keeps its full line, because it
covers the controls.

A control that gains or loses a cap updates `CAPPED_KEYS` in the same change.

## Alternatives

- **Keep every key in the bar.** It repeats what the controls show, and the
  repeats crowd out keys that nothing else shows.
- **Show the caps only in the bar, not on the controls.** A cap on the
  control shows which key presses which button, and the bar cannot.
- **Drop the bar while Alt is up.** The bar is the only place that shows the
  cursor, filter and Theme keys.

## Consequences

- The Help window still lists every key, so a key that left the bar is
  still documented.
- A click on a control still presses it, so the flows a person runs with the
  mouse do not change.
- The bar no longer ends with `alt+? Help` and `alt+q Quit`. Quit stays, and
  Help moves to the top bar.
