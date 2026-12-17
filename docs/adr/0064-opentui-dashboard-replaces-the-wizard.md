# ADR 0064: An OpenTUI dashboard replaces the wizard, and the command line stays append-only

> Status: accepted · Date: 2026-12-01 · Deciders: John Valai

## Context

Bare `macup` at a terminal runs a wizard built from `@clack/prompts`: a chain of select and
multiselect prompts, one question at a time. It cannot show state and act on it in one place. To
get paging and a grid in the picker, macup subclasses `@clack/core`'s `AutocompletePrompt` and pins
core to the version prompts pins (ADR 0028). The wizard and its picker are about 1,300 lines.

The goal is a dashboard: a full-screen view of every tracked package across every backend, with
the verbs one key away. ADR 0005 turned a full-screen library down for a one-row status bar, and
ADR 0042, ADR 0043 and PRD section 6.2 then fixed the stack as clack plus `ui/log.ts` with "no third-party
screen library". Those decisions were right for prompts and a stream of lines. They do not fit a
surface that redraws tables in place.

OpenTUI (`@opentui/core` and `@opentui/react`, 0.9.12 on the decision date) is a terminal
renderer with a Zig core and Yoga flexbox layout. The facts that shaped this decision:

- It runs under Bun, and under Node only from 26.4 with the experimental `--experimental-ffi`
  flag. ADR 0065 settles the runtime.
- It is pre-1.0, ships a release every few days, and broke its API in 0.7, 0.8 and 0.9.
- It has Box, Text, Input, Select and ScrollBox. It has no multi-select, filter input or spinner.
- Its docs describe no plain-text fallback for a pipe, and its default screen disappears on exit.
- `renderer.suspend()` and `renderer.resume()` hand the terminal back and take it again.
- Since 0.8.1 its native packages statically link FFmpeg and carry `LGPL-2.1-or-later`.

A throwaway prototype (branch `prototype/dashboard-layouts`) built three layouts on fixture data,
and the owner used them before choosing.

## Decision

The dashboard is a full-screen OpenTUI surface written with `@opentui/react`. Bare `macup` at a
terminal opens it, and it replaces the wizard. `CONTEXT.md` defines **Dashboard** and
**Command line** as the two surfaces.

**OpenTUI is for the dashboard only.** Every invocation that names a verb, and every run under a
pipe or in CI, keeps the append-only output of ADR 0043 and ADR 0060. The dashboard is loaded with
a dynamic `import()` on its own path, so no verb loads the renderer or its native library. The
dashboard runs the same verbs through the operations module (ADR 0054) and renders the data they
return.

**Layout.** A tab bar holds an ALL tab, one tab for each backend, and a doctor tab. Below it is
one full-width package table, a detail strip for the package at the cursor, and an activity line.
A rounded frame surrounds the whole. Tab moves between backends. The dashboard keeps a working
view at any terminal size by dropping columns, then the detail strip, then the tab badges.

**Behaviour.**

- Tracked packages show at once from the applist. Every available backend is checked in parallel,
  and each shows a checking state until it answers.
- When a verb runs, the activity line opens into a scrolling drawer fed by a dashboard sink for
  `StreamSink` lines. The table moves its cursor to the package being changed, on the ALL tab
  when the open tab does not hold it. The JSON-lines log (ADR 0045) keeps the full record.
- An elevating operation suspends the renderer, runs `sudo -v` on the normal screen as ADR 0040
  requires, and resumes. macup never reads the password.
- On exit, the mutation report (ADR 0056) for the session prints to scrollback through
  `ui/log.ts`. A session that changed nothing prints nothing.
- Search and track is an overlay on a backend tab: an input, then results in place of the table.

**Look.** Colours and glyphs move out of `ui/log.ts` into one theme tokens module that both
surfaces read. The look follows `jv-k/claude-gauge`: inverted pills in capitals, status icons,
green values, dim hints, and no middle dot as a separator. Monokai is the default of a selectable
theme set, where a theme sets colours only. Pills have rounded powerline caps only in terminals
known to draw them, and square ends elsewhere. A `ui` block in the applist sets the theme and the
pill style, beside a `--theme` flag and `NO_COLOR`.

**Scope and order.** The first release covers the wizard's actions plus doctor. Bundles join when
the bundle core lands. The work runs in four stages: the distribution change of ADR 0065, the
theme tokens, the dashboard behind a hidden flag until it reaches parity, then one release that
makes bare `macup` open the dashboard and deletes the wizard, the picker and the clack
dependencies nothing else uses. ADR 0028 lapses with that deletion.

**Licence.** macup accepts the LGPL obligation of OpenTUI's native library and ships the licence
text and a source pointer with the binary and the npm package.

This supersedes ADR 0042. One design language still holds, but its source is the theme tokens
module and not clack's gutter. It narrows ADR 0043 to the command line, and it amends PRD sections 5.4 and
6.2. It diverges from the house stack of ADR 0026, which names clack for interactive work.

## Alternatives

- **Keep clack and extend the picker.** No new runtime and no native code. But clack draws one
  prompt at a time, so a view that shows state and takes actions together is out of reach, and
  each extension is more subclassing of an internal class.
- **Ink.** React for the terminal, pure JavaScript, runs on Node 20. It redraws by rewriting
  lines, with no cell buffer, no scroll regions and a weaker layout story for a table that fills
  the screen. `claude-gauge` uses it for a question flow, which is a smaller job.
- **OpenTUI for every terminal run.** A split-footer progress view during `update` is possible.
  It is the pinned bar ADR 0043 retired, it strips colour from captured lines, and it would load
  a native library for `macup brew list`.
- **A sidebar layout, or overview tiles above one table.** Both were built in the prototype. The
  sidebar spends a fifth of the width on seven labels. The tiles repeat the tab badges and leave
  the table short. Tabs give the table the full width.
- **`@opentui/solid` or the core API.** Solid is what OpenCode uses and updates more finely. The
  core API has no framework dependency. React won on familiarity.

## Consequences

- macup depends on a pre-1.0 library with frequent breaking releases. The versions are pinned
  exactly, and an upgrade is a deliberate change with the frame snapshots as its check.
- The binary is an LGPL distribution until upstream separates FFmpeg (their issue #2088). The
  notice is dropped when that lands.
- macup must build and own a multi-select, a filter input and a spinner for OpenTUI.
- There are two rendering paths, one per surface. The theme tokens module is the only thing that
  keeps them looking like one product, so a colour or glyph outside it is a defect.
- The `ui` block puts presentation in the applist, so a shared applist carries its author's
  theme to another machine.
- The dashboard needs its own tests on the runtime it ships with. ADR 0066 settles that.
- Until the last stage ships, the wizard and the dashboard both exist, and ADR 0028 still binds.

## Amendment: no middle dot anywhere, piped output included (2026-12-03)

The Look asks for no middle dot as a separator. #248 also kept piped output byte-identical, so the command line went on printing `·` between items, and the theme tokens carried it as `GLYPHS.separator` until a person chose (#281).

The choice is that the dot goes everywhere, piped output included (#328). `GLYPHS.separator` is gone. A list of names joins with commas (`deno, gh, netlify-cli`), a summary line is two sentences (`8 packages outdated. Run macup all update to upgrade.`), the trace line reads `exit=0 in 12ms`, and the system box puts the architecture in brackets after the chip. The piped-output snapshot changed once for this, and the release notes say so.

Alternatives considered: keep the dot under a pipe and drop it only on a terminal. Rejected because it gives one command two outputs, and a script that parses the piped form would still break the day the dot went. A thin bar (`│`) in place of the dot was rejected too, because the system box and the framed transcript already draw that glyph as a border.

## Amendment: pills fill in their own colours (2026-12-03)

The Look asks for inverted pills. An inverted pill leaves its text to the terminal's background, which no theme knows, so nobody could say whether a pill was legible, and the dimmed pill under Monokai read darker than it did before the theme tokens (#282). Under the inverse attribute the dashboard's cell buffer also held one colour for the text and the fill, which some terminals draw with no contrast (#341's review).

The choice is that a pill fills in colours of its own (#329). The theme tokens gain four roles: `pillSelected` and `pillMuted` are fills, each with a text colour, `pillSelectedText` and `pillMutedText`. A theme gives a pill its fill and its text together, or neither. Every pair keeps a contrast of 4.5:1 or more, and a unit test computes it from the theme values, a palette colour read through xterm's palette. A round pill's caps draw in its fill colour, so the caps and the body are one colour. The `mono` theme gives no pill colours, and its pills stay inverted in the terminal's own pair. The other command-line pills (section, group and badge) keep the inverse attribute in their role colour for now.

Alternatives considered: keep the inverse attribute and lighten `muted`. Rejected because the text colour would still be the terminal's, so no test could hold the contrast. Reuse the existing roles as fills. Rejected because `muted` and `selection` also colour text, and a colour picked for text on the terminal's background is not one picked to carry text of its own.

## Amendment: the key map for the full list and the filter (2026-12-03)

The prototype filtered the table on `/`, and #264 gave `/` to search and track instead, so nothing filtered the table (#309). The dashboard also showed only tracked packages, so a package could be tracked from it only by searching the registry for a name already on the machine.

The choice is this key map (#331):

- `a` switches the open tab between its tracked packages and everything installed. The `ALL` tab switches too. Each check lists with `showAll` (ADR 0073), so untracked installed packages reach the table, and in that view a bullet marks the tracked rows as `list --all` marks them, with the rule saying what the bullet means.
- `/` filters the open table in place by a part of the name. The filter shows in the table's top rule, and Escape clears it.
- `s` opens the search and track overlay.
- `o` takes over the output drawer from `a`: it opens the drawer, then gives it the scroll keys, then closes it. Escape gives the scroll keys back and leaves the drawer open.
- `space` marks rows. `t` tracks the marked rows when all are untracked, and untracks them after `y` confirms when all are tracked. A mixed mark changes nothing, and the activity line says to mark only tracked or only untracked packages.
- Xcode and System track nothing, so their tabs offer neither `a` nor `t`.

The table marks a row tracked from the tracked packages the dashboard holds, not from `ListResult.tracked`. A track or untrack rewrites those packages without checking the backend again, so the names a check returned would be stale after the first applist write.

Alternatives considered: keep `/` for search and give the filter another key. Rejected because `/` filters in the pager, in less and in k9s, which is where a person reaches for it. Ask before tracking as well as before untracking. Rejected because tracking only adds a name to the applist and is undone with one key, while an untrack drops a name the person chose before.

## Amendment: cards, the section control and mouse input (2026-12-05)

The owner's review of the Dashboard (#444) found the layout hard to read: one frame around everything, a tab bar of pills whose open tab looked like the rest, no visible way between the tracked packages and everything installed, and output with no grouping (#445).

The choice changes the Layout:

- Each region is a card: a box with a rounded border and a title in its top edge. The package table and the column heads are one card, the detail strip is the Selected card, and the output drawer is a third. The rounded frame around the screen goes, so the cards are the only borders. The focused card has the accent border, the others the muted one. The top bar, the cards and the hint line share one left edge, and the spacing between and inside the cards is named in `layout.ts`.
- The tab bar draws each label in capitals. The open tab is its label in the accent colour, underlined, so it reads without colour too. A tab's marker is `↓N` in the warning colour when N tracked packages have an update, or `✔` in the good colour when every one is current. A tab whose check failed, or that tracks nothing, shows none. When tabs overflow, `‹N` and `N›` count the hidden tabs at each end. The keys `1` to `9` open a tab by its place.
- The package card's header holds a section control, `Tracked N` and `All installed N`, with the active half filled as a selected pill is, and the cursor's place as `X / Y`. `a` and a click on a half switch it.
- A card that scrolls draws a scroll track on its right border, with a thumb whose size and place show the part in view. It replaces the "12–30 of 214" text in the rule.
- The size rule keeps its order, with the cards in place of the frame: Pin goes first, then the Plugin column, then State shortens to its glyph, then Latest, then the Selected card, then the tab markers. Short of height, the gap between the cards goes before the gap under the top bar, and both go before the table drops under its floor.

Mouse input is on, through OpenTUI's own events (`onMouseDown`, `onMouseScroll`, `onMouseDrag`). A click opens a tab, moves the cursor to a row, picks a half of the section control, or runs a hint's key through the key map, so a click and its key cannot drift apart. A double click on a row runs its verb: update when it is outdated, install when it is missing, track when it is untracked. The wheel scrolls the package card three rows a notch, and a drag on the thumb moves its view, and either keeps the cursor in the view it lands on. Every key still does what it did.

Alternatives considered: OpenTUI's `scrollbox` for the scroll track. Rejected for the reason `scroll.ts` gives for the window: it keeps its own offset and measures rows the size rule already counts. Draw the track over the card's own right border with an absolutely placed box. Rejected because the card's side is then two renderables in one cell, and the thumb's hit testing would depend on which one draws last. The card draws its right side itself, a cell at a time.

## Amendment: floating windows, and doctor out of the tabs (2026-12-06)

The owner's second review of the Dashboard (#446) found that the doctor's report sat in a tab beside the package tabs though it lists no packages, that help, system facts and a run's output each took the screen their own way, and that nothing showed while the first checks ran.

The choice is floating windows (#446):

- A window is a card centred over the Dashboard, with a drop shadow and a dimmed backdrop behind it. Its title sits in the top edge, and a scroll track runs down its right border when its lines do not fit. Escape, `q` and a click outside close it. Only the top window takes keys, and the bottom bar shows that window's keys, so no window draws key hints of its own.
- The DOCTOR tab goes. `D` or the Doctor button in the top bar opens the Doctor window: a summary line first, then the checks grouped under heading rules that count them, each fix under its check. `r` runs the checks again.
- `S` opens the System window, the machine's facts in two columns. `A` opens the About window: the wordmark, the name and version, the description, the author, the homepage and the licence. `?` opens the Help window, which starts with three paragraphs about macup, then lists the key groups from the key map. The top bar has a button for each of Doctor, System, Help and About, in the cells the tabs leave: the tabs come first, so a button never hides a tab. Where the words do not fit, the buttons show their keys alone (`D`, `S`, `?`, `A`), and where the keys do not all fit, the first ones that do.
- Doctor, Help and Update are large windows with a pager. They leave one free row under the top bar, wrap each line at its own indent, and show their place in a status row, "Lines 35 to 47 of 47", or "35-47 of 47" in a narrow window, even when every line fits. (Amended by ADR 0110: the status row counts lines only while they scroll.) Where a large window would stand less than two cells inside the Dashboard card, it takes the card's own sides and bottom row and casts no shadow, so the screen never shows two borders side by side. The arrows, `j` and `k`, page up and page down, space, `g`, `G` and the wheel move them.
- `u` and `U` open the Update window rather than the drawer. Each step has a heading rule with its place, its action, its versions and its backend, then its output under a gutter, then its result. A Summary closes the run. The window follows new output until the person scrolls back, and `G` follows again. When the run ends, a Copy to clipboard button, and `y`, copy the run as plain text through OSC 52, or through `pbcopy` by way of the `ExecRunner` when the terminal is Apple's Terminal or OSC 52 fails. The button reads "Copied" for two seconds.
- While the first checks run, a loading card lists each plugin with a spinner, then the time its check took, beside the Apple logo and the wordmark. It closes by itself once every plugin has answered. The card and a running update's window say how their work goes, so the activity line under them stays blank rather than say it twice.

The themes change with it. Monokai Modern is the default, and each named scheme paints its own background, so its contrast is known: Monokai Classic (`monokai`), Modern, Machine, Octagon and Ristretto, Dracula and Tokyo Night. Nord, One Dark, Solarized Dark and High Contrast stay, on the terminal's own background, as do `basic` and `mono`. A unit test holds every text colour at 4.5:1 or more against each painting scheme's background and its window fill. To pass it on its own background, Monokai Classic lightens two colours: its red becomes `#ff4f86` and its comment grey `#a59f85`, on the command line too. A theme that leaves the background to the terminal dims behind a window with black, and `mono` does not dim at all. The Dashboard draws 24-bit colours when `COLORTERM` says the terminal has them, and the nearest of the 256 colours otherwise.

Alternatives considered: keep doctor as a tab and add windows only for help and about. Rejected because a tab holds a table of packages, and the doctor's report is a page read once and closed. Use OpenTUI's `scrollbox` for the pager. Rejected for the reason the cards amendment gives: it keeps its own offset and measures rows the size rule already counts. Copy only through OSC 52. Rejected because Apple's Terminal ignores it, and a copy that fails without a word is worse than none.

## Amendment: Alt key caps, theme cycling and the square version tag (2026-12-06)

The owner's review rounds on #445 asked for three more changes, which #535 makes.

- Alt shows the keys. The Dashboard asks the terminal for the kitty keyboard protocol through OpenTUI's `useKittyKeyboard` renderer option, with event types and every key sent as an escape, so Alt arrives as a key of its own, pressed and let go. While Alt is held, each tab, top bar button, header button, Actions menu entry and dialog button shows its key as a bright cap to the left of its label, such as ` u  Update` and ` 1  ALL`. The top bar, the header and the menu count the caps' cells as they fit. Alt with a key acts as that key, and types it into the filter, a Ctrl or Super chord does nothing but Ctrl-C, and a key event without Alt clears the caps, so a lost release cannot leave them on. A terminal without the protocol sends no Alt event and shows no caps. The keys stay written once in `keymap.ts`, and its `altHeld` decides when the caps show.
- `c` picks the next theme and `C` the previous one, round the set. The hint line lists `c Theme` after `enter Actions`, ranked so it shows at 80 columns, where `tab Plugin` gives way to it. The new theme's name flashes in the middle of the screen for 1.5 s with "Saved as your theme", and the Dashboard saves it as `ui.theme` through the applist store, which backs the file up before it writes. When `--theme` chose the run's theme, nothing is saved and the flash says the theme lasts for this run only. Without colour, as under `NO_COLOR`, every theme draws as mono, so the flash says the saved theme shows once colour is on.
- The version is a plain square tag, ` v1.0.0 ` in dark text on the good colour, in the About window and on the loading card, with no rounded or pointed ends. About drops the `macup` pill beside it, since the wordmark above it names macup.

Alternatives considered: read Alt from the Escape prefix a terminal without the protocol sends. Rejected because such a terminal never says when Alt goes up, so the caps could not clear on their own. Show the keys on a toggle key instead of Alt. Rejected because the caps would stay until the key was pressed again. Save the theme on quit rather than on each pick. Rejected because a Dashboard closed by a crash would lose it. Saves run one after another, and a save that changes nothing writes nothing.

## Amendment: the Actions menu and the Update all dialog float (2026-12-06)

The Actions menu and Update all's confirm dialog took the package table's place while they were open, so neither floated over the cards as #445 asked. Drawn over the table, a plain box let the rows show through its blank cells. #536 moves both onto the floating windows' layer.

- The menu and the dialog are floating windows, centred on the screen over the cards, with the same dimmed backdrop and drop shadow. The table, the Selected card and the activity line stay drawn under them.
- The window fills with the theme's panel colour, or the terminal's own background where the theme paints none, as `basic`, `mono` and `NO_COLOR` do, so no row text shows through. No new theme role is needed.
- Their keys do not change. A click outside the window lands on the backdrop and closes it as Escape does: the menu closes, and the dialog cancels. The backdrop stops above the bottom bar, so a click on a hint, such as `y Update` or `enter Run`, still runs its key. The windows of #446 keep the bottom bar under their backdrop.
- No Uninstall dialog exists yet. When one is built, it floats on this layer too.

Alternatives considered: keep each one inside the package card and paint its own fill there. Rejected because it would be a second floating layer beside the windows' one, with its own fill and its own click outside.

## Amendment: the Info sidebar (2026-12-06)

The owner's design pick for #444 adds a sidebar that shows what a backend says about the package at the cursor (#497). The info operation and the `info` verb it runs are ADR 0094's.

- `I`, or the Info button in the top bar, shows or hides the Info sidebar. It is hidden at start. `i` stays Install. The key map owns the key, its hint and its help row, and the Actions menu offers "Show the info" when one row is its target.
- The sidebar is a card on the right of the package card and the Selected card, a third of the width, from 36 to 48 columns. Its title is `Info <name>`, and its first line is the command after a faint `$`. A spinner shows while the command runs. The output follows a blank line, its `==>` heading lines in the accent colour. A long line wraps between words, and the rest of it sits two columns in, so a path or a URL that fits a row stays whole.
- The table drops its Plugin column while the sidebar is open, and fits its other columns to the width left.
- When the cursor moves, the sidebar runs the command for the new row. Each row keeps its result for the session, and a result that arrives after the cursor left its row is dropped, so the row runs its command again when the cursor comes back. A row whose backend has no info command says so.
- The sidebar scrolls with the wheel, and draws a scroll track on its right border when its lines do not fit.
- Below 100 columns, `I` opens the same lines as a floating window, which esc, q, `I` and a click outside close.
- A narrow top bar drops the Info button first, so one that keeps a single button keeps Doctor. The top bar amendment below puts Info first in the drawn order.

Alternatives considered: replace the Selected card with the info. Rejected because the Selected card's tags read at a glance, and the info is a page. Run every row's command as the checks land. Rejected because each command is a query a person may never look at, and `mas info` and `npm view` go to the network.

## Amendment: the top bar's macup pill, pointed pills and the button order (2026-12-06)

The review of #532 found that the top bar did not match the owner's settled design on #445: the `macup` pill was missing, the buttons ran Doctor to Info, and the PLUGINS and SHORTCUTS pills had square ends in white letters. #533 makes these changes.

- The top bar's right group reads, left to right: the `macup` pill, then the buttons Info, Doctor, System, Help and About. This replaces the order in the floating windows amendment and the Info sidebar amendment. A narrow bar still drops Info first, then About, Help and System, so it keeps Doctor longest. The fit takes each button's place in the drawn order apart from its place in that keep order.
- The `macup` pill is bold dark letters on the theme's good colour, with a square left edge. It takes its room from the tabs after the buttons have theirs, as the amendment for #570 below sets out, so it never costs a button its word, and it hides under 100 columns, where the plugin count shows only its number. It is a label and takes no click.
- The `macup` pill, the PLUGINS pill and the SHORTCUTS pill are pointed: the right end is the Powerline arrow U+E0B0 in the pill's fill. Where the terminal draws no powerline caps, by the same `roundPills` decision as the round caps, or where the theme gives no fill, as `mono` does, the end is a blank cell in the fill, the same width. The PLUGINS and SHORTCUTS pills are dark letters on the theme's muted colour, quieter than the brand pill. The command line's muted pill keeps its own colours.

Alternatives considered: give the `macup` pill its room before the buttons. Rejected because it would turn the buttons' words into keys at widths where they show today, and how the tabs and buttons share a narrow bar is #547's. Make the theme's muted pill fill and its text the dark-on-grey pair. Rejected because the command line's section pills and the Selected card's tags read on that fill too, and the tags' coloured words would lose their contrast on a light grey.

## Amendment: a wider Info sidebar that docks from 110 columns (2026-12-06)

The owner's #445 Round 10 pick (2026-12-05) widens the Info sidebar by about a fifth (#566). This replaces the sizes in the Info sidebar amendment.

- The sidebar is 41% of the width, from 43 to 58 columns. It was a third, from 36 to 48.
- Below 110 columns, `I` opens the Info lines as a floating window. The line was 100 columns.

Alternatives considered: none beyond the sizes it replaces. The owner set these in #445 Round 10, and the issue records no other option.

## Amendment: Info shows the selection on the bundles tab and in the search (2026-12-06)

The owner's decision on #561 (2026-12-06): Info shows the selection. The Info sidebar amendment kept it to the package tables, so on the bundles tab and in the search overlay the Info button did nothing.

- In an open bundle, `I` and the Info button show the info of the package at the cursor, and it follows the cursor as a table's does.
- In the search overlay, they show the info of the highlighted result once there are results, and it follows the highlight. A click on the Info button there leaves the overlay open.
- The bundle table, a bundle's preview and a search with no results select no package. The top bar draws no Info button there, `I` does nothing, and a sidebar opened elsewhere hides until there is a package to show again.

Alternatives considered: info about a bundle itself on the bundle table. The owner's decision hides the button there instead, and #561 puts new info content for a bundle out of scope.

## Amendment: the final review's markers, keys and lists (2026-12-06)

The final review of the second polish round (#447) held every view against lazygit, k9s and gitui, and walked five flows from the screen alone. It changes these rules:

- A tab's marker counts the rows its Tracked section shows. That section holds every row of a backend with no applist keys, as Xcode and System, so their tabs carry `↓N` too, and the `ALL` tab's marker counts what Update all updates and the activity line calls outdated. The cards amendment's rule, which counted only the applist's packages, left `ALL ↓2` over `Update all 5`.
- While Alt is held, the section control shows its key, `a`, before it, as Update and Update all show theirs.
- A click on a row of the bundle table, or of an open bundle, moves the cursor to it, as it does on a package table.
- On the bundle table `enter Open` ranks with the filter in the hint line, and shows only while there is a bundle to open. `alt+x Back out` ranks with `alt+i Install`. So opening a bundle and backing it out needs no help at 120 columns.
- The Update all and Uninstall dialogs line their packages up in columns: name, plugin, then the versions.
- A bundle's install preview says where the bundle is defined as the Selected card does, from the home directory as `~` and with a capital.

Alternatives considered: rank `alt+c Theme` lower to make room for the bundle keys. Rejected because the Alt key caps amendment ranks it so it shows at 80 columns. Name the retry key in a failed or timed-out check's panel. Rejected because #479 keeps keys out of the designed states, since a check cannot run while a verb runs.

## Amendment: the macup pill takes its room before a tab (2026-12-06)

The top bar amendment showed the `macup` pill only in the cells the tabs and buttons left. With all nine plugin tabs, those cells are too few at 120 columns, so the owner's #445 design showed no brand at 120x40 (#570).

- At 100 columns and over, the pill takes its room from the tabs, after the buttons have theirs. Where the tabs leave too little, as many tabs as it needs clip behind the `‹` and `›` arrows to make it, the way they clip for the buttons' words.
- The buttons show what they showed without the pill: their words wherever their words fit, and at least the key cap of Doctor, the button the bar keeps longest.
- The selected tab still always shows. Where it alone leaves no room beside the buttons, the pill hides.
- Under 100 columns the pill still hides, as the top bar amendment sets.

Alternatives considered: give the pill its room before the buttons' words. Rejected for the reason the top bar amendment gives: it would turn the buttons' words into keys at widths where they show today. A clipped tab stays one click or one key away behind the arrows, and a key cap in place of a word hides what the button does.

## Amendment: a first-run wizard as a window (2026-12-07, #673)

ADR 0096 brings a wizard back, as a floating window of the Dashboard rather than a chain of prompts. When bare `macup` finds no applist at the default path, the Dashboard opens with the wizard on top. It scans the plugins a person ticks, offers the starter bundles, writes the applist and installs the bundles in the Update window. A `--applist` that names a missing file stays an error, and under a pipe bare `macup` still prints its one-line hint.

## Amendment: a Refresh button that checks again or rescans (2026-12-07, #677)

The owner asked for a rescan or refresh button on 2026-12-07, and chose one **Refresh** button that offers both. This changes one #509 decision: the owner had said no Dashboard key opens the wizard. Refresh opens only the wizard's Scan step (ADR 0096), not the whole wizard, so `macup setup` stays the way to rerun the wizard.

- The top bar's right group reads, left to right: the `macup` pill, then Refresh, Info, Doctor, System, Help and About. This replaces the order in the top bar amendment. A narrow bar drops Info first, then Refresh, then About, Help and System, so it still keeps Doctor longest.
- The buttons' words may take half the bar where they took two fifths (#547), so all six words still show at 120 columns and the tabs clip one more tab behind the arrows there. Under that share the words turn to key caps, as before, so at 100 columns and under the bar shows caps.
- A click on Refresh, or `alt+R`, opens a menu built from the Actions menu: **Check for updates** (`r`) runs the check `alt+r` runs on the open tab, and **Rescan for new packages** (`n`) opens a window. `alt+r` still checks at once. `alt+R` was free under ADR 0091: a capital, as the window keys are, so `alt+r` keeps the check.
- The rescan window is the wizard's Scan step over the Dashboard's plugins that track packages: a spinner a plugin, then what each found that the round's set does not track yet, by applist key, through the drift `init` reads (ADR 0047). A plugin that cannot run here leaves the list, and one whose scan fails says why. The person accepts or rejects each list whole, and `enter` sends a `rescan` verb, the wizard's setup save with no bundle: one save through the store, merged as `init` merges, never pruning. The ALL tab then shows the new rows. `esc` or `q` closes the window with nothing written.
- While a verb or a check runs, the button is faint and takes no click, `alt+R` does nothing, and the menu's entries are faint and take no key.

Alternatives considered: two buttons, one for each. The owner chose one, and a seventh word would not fit at 120 columns. Open the whole wizard from the button. Rejected because the wizard's Welcome, Plugins and Bundles steps are setup, and a rescan wants only the scan. Show every found package, tracked or not, as the wizard's Scan step does. Rejected because a rescan over an applist asks what is new, and a list of what is tracked already hides it. Keep the two-fifths share and let Refresh show its key cap at 120 columns. Rejected because the share turns every word to a cap at once, so all six buttons would lose their words there.
