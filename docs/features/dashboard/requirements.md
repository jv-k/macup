# Dashboard

Running `macup` with no arguments at a terminal opens the dashboard: a full-screen OpenTUI view of every tracked package across every backend, with the verbs one key away (ADR 0064). It replaced the wizard in #250. The PRD's goal G6 pairs it with explicit args for scripting: every verb the dashboard runs is the same operation the command line runs (ADR 0054).

## Requirements

### Entry and exit

1. Bare `macup` opens the dashboard only when stdin and stdout are both a TTY. Otherwise it prints one line, `macup — N plugin(s). Run with --help or a command.`, and exits 0.
2. The dashboard is loaded by a dynamic `import()`, so no verb loads OpenTUI or its native library (`test/regression/verbs-do-not-load-opentui.test.ts`).
3. Outside Bun, the runtime of the compiled binary (ADR 0065), bare `macup` at a terminal fails with ``the dashboard needs Bun: run the compiled macup binary, or run the source with `bun` ``.
4. An unknown top-level flag (`macup --bogus`) is rejected with exit 1 before the dashboard opens. There is no `--dashboard` flag.
5. `alt+q`, Escape at rest, or Ctrl-C quits. Escape steps back first: it closes the window or menu on top, then clears the filter, then the marks (ADR 0091, #558). On quit the session's mutation report prints to scrollback, and a session that changed nothing prints nothing.

### Layout

6. A tab bar holds an `ALL` tab, one tab for each available backend, and a `DOCTOR` tab. Tab and Shift-Tab move between them.
7. Below it are one package table, then the Actions row of buttons for the open tab, then the key hints. Every verb runs in the run window, which follows its output. `alt+o` opens the run window again once it is closed. While a verb runs with its window closed, its button on the Actions row shows the spinner, and a click on it opens the window.
8. Tracked packages show at once from the applist, every available backend is checked in parallel, and `alt+r` checks them again. Each check lists everything installed (`listPackages` with `showAll`, ADR 0073).
9. `alt+a` switches the open tab between its tracked packages and everything installed, where a bullet marks the tracked rows as `list --all` marks them. The `ALL` tab switches too. The Xcode and System tabs track nothing and offer neither `alt+a` nor `alt+t`.
10. Typing filters the table in place at once by a part of the name, ignoring case, and the bundle table by bundle name (#558). The filter shows in the table's header, Backspace edits it, and Escape clears it. So every shortcut on a table is Alt with its key, and a modal layer keeps its bare keys (ADR 0091).

### Verbs

11. Space marks rows. `alt+u` and `alt+i` update and install the marked rows, or the row at the cursor when none is marked. `alt+U` updates everything on the tab, or every backend on the `ALL` tab.
12. `alt+t` tracks the marked rows when all are untracked, each under the applist key of its kind, and untracks them after `y` confirms when all are tracked. A mixed mark changes nothing, and the activity line says to mark only tracked or only untracked packages.
13. One verb runs at a time. While it runs, the run window streams the backend's output and the cursor follows the package being changed.
14. `alt+s` opens the search and track overlay. Tracking from it edits `applist.yaml` only.
15. A verb that needs root suspends the renderer while `sudo -v` asks for the password on the normal screen, then the dashboard resumes (ADR 0040).

### Scrolling

16. A list longer than its view scrolls only when the cursor would leave it, and keeps two rows of context above and below the cursor. The table's top rule says which rows show (`12–30 of 214`). The arrows move, PgUp and PgDn page, and Home and End jump. A window's pager also takes `j`/`k` and `g`/`G`, as the pager does, while a table types them into its filter.
17. The run window follows the tail until the person scrolls it back. While it is scrolled back it holds its place, and `G` returns it to the tail. It keeps every package's step heading and the last 500 lines of output. Long lines wrap.

## Source of truth

- apps/cli/src/cli/main.ts (bare `macup`: dashboard or hint)
- apps/cli/src/dashboard/ (the dashboard itself)
- apps/cli/test/unit/cli/main.test.ts
- apps/cli/test-dashboard/ (render tests under `bun test`, ADR 0066)
- apps/docs/content/docs/dashboard/
- docs/adr/0064-opentui-dashboard-replaces-the-wizard.md

## Out of scope

Bundles, which join the dashboard when the bundle core lands (ADR 0064).
