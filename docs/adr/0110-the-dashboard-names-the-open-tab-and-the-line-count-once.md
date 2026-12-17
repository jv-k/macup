# ADR 0110: The Dashboard names the open tab once, and counts lines only when they scroll

> Status: accepted · Date: 2026-12-17 · Deciders: John Valai

## Context

The polish rounds set the rule that one screen says each thing once, and that
a fact shows only when it helps. Two places broke it.

The breadcrumb read `MACUP › 9 PLUGINS › BREW` (ADR 0100). The folder tab
under it also said `BREW`, with its outdated count, and was drawn open onto
the package card. So the screen named the open tab twice, one row apart.

Doctor, Help and the run window said their place, such as
`Lines 1 → 5 / 5`, even when every line fitted (ADR 0064, #446). With no
lines out of view, the counter told the person nothing that the window did
not already show, and round 9 had already dropped the scroll keys from the
shortcuts bar in that case.

## Decision

**The breadcrumb stops at the plugin count.** It reads `MACUP › 9 PLUGINS`,
and that last crumb takes the selected fill. The open folder tab names the
plugin. The BUNDLES tab still reads `MACUP › 4 BUNDLES`.

**A pager counts its lines only while they scroll.** `placeText()` in
`apps/cli/src/dashboard/window-lines.ts` returns nothing while every line is
in view from the top. Once the lines run past the window, the bottom edge
says `Lines 35 → 47 / 47` as before.

## Alternatives

- **Keep the tab's name in the breadcrumb and take it off the folder tab.**
  The folder tabs are how a person moves between plugins, so each one needs
  its label.
- **Keep the counter at all times, as #446 asked.** It repeats what the
  window shows, and with the scroll keys gone it reads as a hint that the
  lines scroll.
- **Show `All lines` in place of the counter.** It is still a fact the window
  already shows.

## Consequences

- The top bar has more room for its buttons on a narrow screen.
- Tests read the open tab from the folder tabs with `shownTab()` in
  `apps/cli/test-dashboard/harness.tsx`, not from the breadcrumb.
- A window's bottom edge can be empty, or hold only its button, such as
  `Copy to clipboard`.
