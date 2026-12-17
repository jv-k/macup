# ADR 0100: The Dashboard takes layout H: a breadcrumb, folder tabs and one Actions row

> Status: accepted · Date: 2026-12-10 · Deciders: John Valai

## Context

The Dashboard's top bar, tab bar, Selected card and output drawer each take rows from the package
table (ADR 0064). To act on one package, a person looks in four places: the tab bar for where they
are, the package card's header for the Update buttons, the Selected card for the package, and the
drawer for what a verb said.

The owner built eight prototype layouts on the `prototype/plugin-controls` branch, from 2026-12-07
to 2026-12-10, and chose layout H. The prototype shows how each part looks. Its code holds parts of
the seven layouts the owner did not choose, and most of the Dashboard's render tests fail on that
branch, so it does not merge as it is. Issue #710 builds layout H on `main` in six slices, and each
slice cites this record.

## Decision

**The top bar is a breadcrumb.** It reads `MACUP › 9 PLUGINS › BREW`, or `MACUP › 4 BUNDLES` on the
BUNDLES tab. (Amended by ADR 0110: the breadcrumb stops at `9 PLUGINS`, and the
open folder tab names the plugin.) Its buttons follow, in this order: Update macup, only while a newer macup is out (ADR
0098), Shortcuts, Refresh, Doctor, System, Help, About, then `✕`. A narrow bar shows the buttons'
keys in place of their words, then drops buttons in a fixed keep order, so no button runs off the
screen. `✕` is kept longest. Button ends are round where the theme's pills are round
(`roundPills`), and square elsewhere. The breadcrumb never uses the Apple logo glyph (U+F8FF),
because only an Apple font draws it.

**Shortcuts is a toggle, and its start follows the terminal.** While it is on, the shortcuts bar
stays shown in a row of its own under the Actions row, and the button is filled. While it is off,
the layout keeps no row for the bar. Holding Alt draws the bar over the bottom row, so nothing
under it moves (the owner, 2026-12-11). A held Alt reaches the Dashboard only over the kitty
keyboard protocol, so Shortcuts starts on, and turns off once the terminal reports the protocol,
which the renderer can learn after the first frame. Elsewhere the bar always shows, and the
Actions row never asks for a held Alt. Once the person presses Shortcuts, their choice stands, and
no later report changes it (the owner, 2026-12-11).

**`✕` in the top bar quits, and so does each quitting key, under one rule.** `✕`, `alt+q` with no
window on top, `q` in a menu, a dialog or a preview, `esc` with nothing left to close and `ctrl+c`
quit at once when no verb runs. While a verb runs, each asks first in a Quit dialog, with the focus
on Cancel, and quits once that question is open. The question draws above any window on top and
takes the keys before it (the owner, 2026-12-11).

**The tabs are folder tabs.** They are three rows of box-drawing characters, and the package
card's top edge opens under the selected tab. The plugin tabs sit on the left, and the tabs that
do not fit are counted as `‹N` and `N›` at the ends. A click on a count scrolls the tabs.
`+ BUNDLES` sits on its own at the right end. While Info is available and not docked, an INFO tab
follows it, and the Info button leaves the top bar. A tab whose check still runs shows the spinner
as its mark. While Alt is held, each tab shows its key: `1` to `9`, `b` for BUNDLES, `I` for INFO.

**The package card has no title.** A Display card at its top holds one row: the Tracked and All
installed segments, the subtype control where the plugin has subtypes, the filter as a pill, the
marked count as a chip, and the activity line. The cursor place (`1 / 9`) sits in the card's bottom
edge. Column heads are bold and underlined, and an outdated row ends its Installed cell with a `→`
in the warning colour.

**One Actions row replaces the Selected card.** It sits under the cards and spans both columns.
Its buttons share one width, and each button's fill shows what it does. On a package tab it holds
Rescan, Update all, Track or Untrack, and Update. On the BUNDLES tab it holds Rescan, Install
bundle and Back out.

**Every verb runs in the run window, and the drawer goes.** `Alt+o` opens the run window. Every
window has `✕` in its top edge, and a click on it closes the window, as Escape does.

**The side cards end level with the package card.** The docked Info card has a folder tab
`✕ INFO <name>` in place of its title. On the BUNDLES tab, a bundle card docks for the bundle at
the cursor, or floats over the list where it cannot dock.

**Empty states are a muted pill, or a small card for a problem.** A plain state is its title alone
in the middle of the view. An error or problem state is a small card in the state's colour with the
reason inside it.

**Each new key is in the Key map** (ADR 0091): `Alt+b` opens the BUNDLES tab, `Alt+e` steps the
subtype control, and Enter in the bundle card's package list opens the Actions menu.

## Alternatives

- **Keep the tab bar and the Selected card, and add the missing buttons to them.** The four places
  stay four places, and the table keeps losing rows to them.
- **Merge the prototype branch as it is.** It carries six other layouts and their dead code, and
  its render tests fail.
- **Layouts A to G.** The owner compared all eight on screen and chose H.

## Consequences

The table gains the rows the Selected card and the drawer took. The folder tabs cost two rows over
the card's edge, and the gap under the top bar goes, so the table has one row less until the later
slices take the Selected card and the drawer away.

A person finds where they are in the breadcrumb, and what they can do in one row of buttons.

Every Dashboard render test and gallery snapshot that draws the top bar, the tabs or the cards
moves with the slice that changes them. The docs section for the Dashboard and its stills change
once the last slice lands.

The Settings window (#697, #698) builds on this layout.
