# New-user stories: install and package tracking

These stories follow a new person from "I heard about macup" to "macup tracks my packages and
keeps them current". Each story gives the person and their Mac, the path macup offers today,
where that path is weak, what a good result looks like as testable criteria, and the issues that
carry the work. The work is grouped in #747. A shareable copy of this doc is at
https://claude.ai/artifact/27Us6TFN3teG45tF9Yvgmh.

Use the stories for two things: to write one step-by-step set-up guide (#738), and to choose
which first-run changes to build next.

The paths come from the code and docs as of 2026-12-13: the first-run wizard (ADR 0096), the
starter bundles (ADR 0095), `macup init` and `macup diff` (ADR 0047, ADR 0085), and the docs
site pages under `apps/docs/content/docs/getting-started/` and `recipes/`. Where a story names
friction, it names the evidence. Where the evidence is a run, the run is in
[Checked by running macup](#checked-by-running-macup).

## The people

The PRD (section 3) names two personas. The stories split them by the state of their Mac,
because that state decides the path more than the persona does.

| Person | Who they are | Stories |
|---|---|---|
| The tool-forward developer | Uses three or more package managers, keeps dotfiles in git, and is at home in the terminal. | 1, 2, 3, 4, 7, 9 |
| The cautious upgrader | Avoids `brew upgrade` because it once broke their setup. Wants a preview, pins and an undo. | 8 |
| The new team member | Arrives with a company laptop and a team bundle, and did not choose macup. The PRD's bundle use cases imply this person. | 5, 6 |

## The journey

Every story passes through some of these six stages. The set-up guide (#738) follows the same
order.

| Stage | What the person does | Commands and screens |
|---|---|---|
| 1. Prepare | Installs Homebrew and the other package managers | `xcode-select --install`, Homebrew, `mas` |
| 2. Install | Gets macup | `brew install jv-k/tap/macup`, `npm i -g macup`, release binary |
| 3. Track | Records what they care about | first-run wizard, `macup init`, `<plugin> track` |
| 4. Install tracked | Puts the tracked set on the machine | `macup all install`, `macup bundle install` |
| 5. Update | Brings packages current, safely | `--dry-run`, `pin`, `skip`, `all update`, `undo --run` |
| 6. Keep current | Lets macup watch and act without being asked | shell notice, `schedule`, `diff`, `doctor` |

## Story index

| # | Story | Starting state | Today's path works? | Work |
|---|---|---|---|---|
| 1 | [First look on a Mac in use](#1-first-look-on-a-mac-in-use) | Homebrew and npm in use, no applist | Yes | #734, #716, #738 |
| 2 | [Too much to track](#2-too-much-to-track) | Hundreds of installed packages | Partly | #740, #745 |
| 3 | [A Mac with nothing on it](#3-a-mac-with-nothing-on-it) | No Command Line Tools, Homebrew or Node | No | #738, #739, #742 |
| 4 | [A new Mac from my dotfiles](#4-a-new-mac-from-my-dotfiles) | An applist in a dotfiles repo | No: tracked packages go missing without a word | #741, #730, #743, #738 |
| 5 | [A new hire with a team bundle](#5-a-new-hire-with-a-team-bundle) | A bundle in the team's repo | Yes, outside the wizard | #744, #738 |
| 6 | [I skipped the wizard](#6-i-skipped-the-wizard) | An empty applist | Partly | #740 |
| 7 | [Tracking drifts over the weeks](#7-tracking-drifts-over-the-weeks) | Installs made outside macup | Partly | #746, #738 |
| 8 | [My first update, carefully](#8-my-first-update-carefully) | Tracked packages, fear of a broken upgrade | Partly | #731, #734, #738 |
| 9 | [Set and forget](#9-set-and-forget) | Setup done | Yes, but hidden | #740, #738 |

---

## 1. First look on a Mac in use

**Who.** Priya is a backend developer. Her Mac is a year old, with 80 Homebrew formulas, 15
casks and a handful of npm globals. She has heard of macup and gives it ten minutes.

**Story.** As a developer with a Mac in use, I want to see everything that is outdated in one
place within a few minutes of installing macup, so that I can decide whether macup is worth
keeping.

**Today's path**

1. `brew install jv-k/tap/macup`, or `npm i -g macup`, which the Quick start shows instead.
2. `macup`. No applist exists at the default path, so the wizard opens over the Dashboard.
3. Welcome names the applist path, `~/.config/macup/applist.yaml`.
4. Plugins ticks every plugin whose command is on the PATH: here `brew`, `npm` and `pip`.
5. Scan runs `init`'s detection for each ticked plugin and shows a count for each.
6. Bundles offers `cli-essentials`, `web-dev` and `design`. She ticks none.
7. Review, then `enter`. macup writes the applist, and the Dashboard opens on the ALL tab.
8. The ALL tab shows the outdated count across every plugin.

**Friction**

- The Dashboard counts skipped and pinned packages as outdated (#734). Priya has no skips yet,
  so this bites later, at story 8. But the Dashboard and `macup outdated` can then disagree,
  and the first time they do, she stops trusting both.
- The Quick start says `npm i -g macup`, and the Installation page puts Homebrew first. A reader
  who opens both does not know which to use.
- On a narrow terminal the Welcome step cuts the applist path (#716), so the one fact that step
  exists to show is lost.

**Good looks like**

- Given a Mac with Homebrew, when the person runs the install command and then `macup`, then
  they reach a Dashboard with tracked rows and an outdated count, with no other command typed.
- Given any applist, the ALL tab's outdated count equals the count `macup outdated` reports.
- The Quick start and the Installation page recommend the same install command.
- At 80 columns the Welcome step shows the whole applist path.

**Work:** #734, #716, #738.

---

## 2. Too much to track

**Who.** Marco has used the same Mac for five years. Homebrew holds 212 formulas and 38 casks.
Many were one-off experiments. He wants macup to track the tools he relies on, not his history.

**Story.** As a developer with a large install base, I want to choose what macup tracks, so
that my applist holds what I care about and not every experiment I installed once.

**Today's path**

1. The wizard's Scan step shows `brew  212 formulas, 38 casks`.
2. He can accept or reject Homebrew's list as a whole. There is no choice per package (ADR
   0096, from the owner's decision on #509: "whole lists in the first version").
3. To shrink the list he accepts it, then marks rows on the Dashboard with Space and untracks
   them with `alt+t`, or he edits `applist.yaml` by hand.

**Friction**

- The only choices are "all of Homebrew" and "none of Homebrew". A large install base gives
  either a noisy applist or an empty one.
- `init` records `brew leaves`. A formula he installed on purpose that another formula depends
  on is not tracked, and the wizard does not say so. The Quick start explains it in a callout,
  which Marco never reads because the wizard did the work.
- Untracking 100 rows afterwards is slow, and it does not feel like part of setup, so the noisy
  applist stays.

**Good looks like**

- Given a finished Homebrew scan, when the person opens that plugin's row, then they can untick
  single packages, and the write records only the ticked ones.
- Given an accepted Homebrew list, the Scan step says that dependencies are left out and names
  `macup brew track <name>`.

**Work:** #740 (the dependency note), #745 (per-package review, which needs an owner decision
because it reopens #509).

---

## 3. A Mac with nothing on it

**Who.** Sam has a new MacBook, straight from the box. It has no Command Line Tools, no Homebrew
and no Node. Sam wants macup to be the first tool, and to build the rest of the setup from it.

**Story.** As a developer with a clean Mac, I want one guide from an empty machine to a working
setup, so that I do not have to find out in what order to install the tools that macup needs.

**Today's path**

1. The Installation page offers Homebrew, npm, pnpm, npx or a release binary. A clean Mac has
   no Homebrew and no Node, so only the release binary works.
2. Sam downloads `macup-darwin-arm64`, checks it, and moves it to `/usr/local/bin`, which needs
   `sudo` on a clean Mac.
3. `macup` opens the wizard. On the Plugins step nearly every row is greyed out:
   `` `brew` was not found on PATH ``.
4. Sam leaves macup, finds the Homebrew install command on brew.sh, and runs it. The Homebrew
   installer asks for the Command Line Tools. Then Sam runs `brew install mas` and signs in to
   the App Store app.
5. `macup setup` opens the wizard again, now with the plugins available.

**Friction**

- No page gives the order: Command Line Tools, Homebrew, macup, then `mas` and an App Store
  sign-in.
- A missing command's reason names the command but not how to get it. Only `appstore` adds a
  hint (`install via: brew install mas`), so the rows are not consistent (#739).
- The `xcode` plugin needs `mas`, though it reaches the Command Line Tools through
  `xcode-select` and `pkgutil`. On a clean Mac the one plugin that could install the Command
  Line Tools is unavailable until Homebrew and `mas` are in, and Homebrew needs the Command Line
  Tools first (#742).
- A wizard with every row greyed out looks like a broken install, not a to-do list.
- The release binary page does not say that `/usr/local/bin` may need `sudo`.

**Good looks like**

- Given a clean Mac, the set-up guide lists every step in order, with the command for each,
  and each command runs as written.
- Given a missing command, every plugin's reason says how to install it, in the wizard and in
  `macup plugins`.
- Given a Mac with no `mas`, the person can install the Command Line Tools through macup, or the
  guide says to run `xcode-select --install` first.

**Work:** #738, #739, #742 (needs an owner decision).

---

## 4. A new Mac from my dotfiles

**Who.** Priya again, a year later, on her next Mac. Her applist is in her dotfiles repo. She
wants the new Mac to have what the old one tracked, without remembering it.

**Story.** As a developer with an applist in my dotfiles, I want a new Mac to install what my
old Mac tracked, so that I do not rebuild my setup from memory.

**Today's path** (from `recipes/reproduce-a-machine.mdx`)

1. Install macup.
2. Copy the applist to `~/.config/macup/applist.yaml`, or set `MACUP_APPLIST` to the dotfiles
   copy.
3. `macup all install --dry-run`, then `macup all install`.

**Friction**

- The order matters, and only the recipe says so. If she runs bare `macup` before step 2, the
  wizard scans a near-empty Mac and writes a new applist at the default path. A later `cp`
  overwrites it without a word, and `ln -s` fails because the file exists.
- If her dotfiles set `MACUP_APPLIST` before the clone is in place, every command stops with
  an error (ADR 0044). That is right for a typo, but it blocks a fresh machine.
- `all install` leaves out a tracked package whose plugin's command is missing. It warns at the
  top, among warnings for plugins she does not track, then says `Dry run: 1 planned`. The
  `--json` summary counts `unavailable: 0` (#741). She believes the install is complete.
- App Store apps are tracked by name, not by ID, so a new Mac cannot install them from the
  applist (#730).

**Good looks like**

- Given an applist file or URL, when the person runs bare `macup` for the first time, then the
  wizard offers to use that applist, and never writes over a file that exists.
- Given a tracked package whose plugin is missing, `all install` lists it as `unavailable`
  with the reason, in the human summary and in `--json`.
- Given App Store apps in the applist, a new Mac installs them from the applist alone.

**Work:** #741, #730, #743 (needs an owner decision), #738.

---

## 5. A new hire with a team bundle

**Who.** Alex starts at a company that keeps a `team-baseline` bundle in its tooling repo. The
laptop comes with a company image. Alex's first-day checklist says "install macup and the team
bundle".

**Story.** As a new team member, I want to install my team's standard tools from one name or
URL, so that my laptop matches my team's on the first day.

**Today's path** (from `recipes/set-up-a-laptop-from-a-bundle.mdx`)

1. Install macup.
2. `macup bundle install <url-or-name> --dry-run`, which shows the report before the fact (ADR
   0057).
3. `macup bundle install <url-or-name>`. The bundle is adopted into the applist.

**Friction**

- The checklist says "install macup", so Alex runs `macup`, and the wizard opens. It offers only
  the three starter bundles. To use the team bundle, Alex must skip the wizard or finish it,
  then use the command line.
- If Alex finishes the wizard with its defaults, it tracks everything on the company image.
  Alex did not ask for that, and the team bundle already covers it.

**Good looks like**

- Given a team bundle URL or path, the person can install it from the wizard's Bundles step,
  with the same preview a starter bundle shows.
- Given a person who arrives with a bundle, the scan does not track the company image unless
  they tick it.

**Work:** #744 (needs an owner decision), #738.

---

## 6. I skipped the wizard

**Who.** Jordan likes to look around before committing to anything. Jordan presses `q` on the
Welcome step.

**Story.** As a person who skipped setup to look around first, I want to get back to setup
later, so that a skip is not a dead end.

**Today's path**

1. `q`, then yes on "Skip setup?". macup writes an empty applist, and the Dashboard opens with
   "Nothing tracked".
2. To return, Jordan must know `macup setup`. No Dashboard key opens the wizard (ADR 0096).

**Friction**

- The skip question does not say how to come back.
- The empty ALL tab says "Nothing tracked" and gives no next step. The "Every plugin is
  disabled" state, in the same code, does give one, so the pattern exists.

**Good looks like**

- Given the skip question, it names `macup setup`.
- Given an applist that tracks nothing, the ALL tab names `macup setup` and `alt+a`.

**Work:** #740.

---

## 7. Tracking drifts over the weeks

**Who.** Marco, three months after story 2. He still runs `brew install` and `npm i -g` by
habit. His applist is now 20 packages behind his Mac.

**Story.** As a developer who installs outside macup, I want macup to tell me when the machine
and the applist differ, so that the applist stays a true record without a monthly clean-up.

**Today's path**

1. `macup diff` shows installed-but-untracked and tracked-but-not-installed packages, with the
   command that resolves each, and exits 1 on drift.
2. `macup setup` or `macup init` adds what is new. `macup init --prune` untracks what is gone.
3. On the Dashboard, `alt+a` shows everything installed, and a bullet marks the tracked rows.

**Friction**

- Nothing reports drift unless Marco asks. The shell notice from `eval "$(macup init zsh)"`
  reports outdated packages, not drift.
- Three commands do overlapping jobs (`diff`, `init`, `setup`). A new person cannot tell which
  to run.

**Good looks like**

- The set-up guide gives one answer: run `macup diff` to see drift, then `macup init` to track
  what is new.
- If the owner chooses a surface, it reports untracked packages counted as `diff` counts them,
  and adds no time to a shell start.

**Work:** #746 (needs an owner decision), #738.

---

## 8. My first update, carefully

**Who.** Dana is the cautious upgrader. A Homebrew upgrade once broke Dana's Postgres for a day.
Dana installed macup for the preview and the pins.

**Story.** As a cautious upgrader, I want to see exactly what an update will do and hold back
what I distrust, so that my first update does not break my work.

**Today's path**

1. `macup all update --dry-run` prints every command and runs none.
2. `macup brew pin postgresql@16 16.4` and `macup brew skip <name>` hold packages back.
3. `macup all update`, then `macup undo --run` if an update went wrong, where the plugin
   supports a rollback (ADR 0078).

**Friction**

- `<plugin> update` changes tracked packages only, but `all update` changes every outdated
  package. Dana learned the first from the Quick start and does not expect the second.
- `outdated`, `check`, the shell notice and the Dashboard still count skipped and pinned
  packages (#731, #734). After an update Dana sees "3 outdated" for exactly the packages Dana
  held back, and wonders whether the pins worked.

**Good looks like**

- The set-up guide states the scope of `<plugin> update`, `<plugin> update --all` and
  `all update` in one table.
- Given only held-back packages remain, every count reads zero and `macup check` exits 0.

**Work:** #731, #734, #738.

---

## 9. Set and forget

**Who.** Priya, after story 1. She likes what she sees and wants macup to run without her.

**Story.** As a developer who has finished setup, I want macup to check and update without me,
so that I stop thinking about package updates.

**Today's path**

1. `eval "$(macup init zsh)"` in `.zshrc` for a notice once per shell session.
2. `macup schedule install` for a launchd agent that logs and notifies (ADR 0079).
3. `macup install-completions` for tab completion.
4. `macup doctor` to check the result.

**Friction**

- The wizard ends at the Dashboard and names none of these. Priya finds them only if she reads
  the docs site's guides.

**Good looks like**

- Given a finished wizard, the Review step names the three follow-up commands in no more than
  three lines.
- The set-up guide ends with the same three commands, plus `macup diff` and `macup doctor`.

**Work:** #740, #738.

---

## Checked by running macup

These runs back the friction in stories 3 and 4. They used the source CLI under Bun on
2026-12-13, with a PATH cut down to hide package managers. The applist and the JSON output are
in `docs/qa/new-user-stories/`.

**A Mac with no package managers.** With only `/usr/bin:/bin:/usr/sbin:/sbin` on PATH:

```text
$ macup plugins
plugins: 3 / 10 available  (platform: darwin)

  ✖ brew      Homebrew                          missing: brew
  ✖ npm       npm (global)                      missing: npm
  ✖ pnpm      pnpm (global)                     missing: pnpm
  ✔ pip       pip (global)                      list, install, update, track, untrack
  ✖ go        go (global)                       missing: go
  ✖ cargo     cargo (global)                    missing: cargo
  ✖ appstore  Mac App Store                     missing: mas
  ✖ xcode     Xcode (app + Command Line Tools)  missing: mas
  ✔ system    macOS system updates              list, install, update
```

`pip` shows as available because macOS ships `/usr/bin/pip3`. On a clean Mac that file asks to
install the Command Line Tools when it runs. Nobody has checked that case on a clean machine
yet.

**A tracked plugin that is missing.** With an applist that tracks `jq` under `brew` and
`golang.org/x/tools/cmd/stringer` under `go`, and a PATH that holds `brew` but not `go`:

```text
$ macup --applist applist.yaml all install --dry-run
  ! Plugin "npm" unavailable: `npm` not found on PATH.
  ...
  ! Plugin "go" unavailable: `go` not found on PATH.
  ...
INSTALLING ALL PLUGINS
[dry-run] brew install jq
  ℹ brew    jq  planned
  Dry run: 1 planned
```

The `--json` form lists no `go` plugin and no `stringer` package, and its summary counts
`"unavailable": 0`.

---

## The work

Thirteen issues carry the work: seven are ready to build, one waits for triage, and five need an owner
decision first. All are grouped in #747.

| Issue | Change | Stories | State |
|---|---|---|---|
| #741 | `all install` and `all update` report tracked packages whose plugin is missing | 4 | Ready for an agent |
| #734 | Dashboard does not count skipped and pinned packages as outdated | 1, 8 | Needs triage |
| #731 | `outdated`, `check` and the shell notice hold back skipped and pinned packages | 8 | Ready for an agent |
| #739 | Every unavailable plugin says how to install its command | 3 | Ready for an agent |
| #740 | Wizard says what the scan left out, how to come back, and what to do next | 2, 6, 9 | Ready for an agent |
| #716 | Wizard shows the whole applist path on a narrow window | 1 | Ready for an agent |
| #730 | App Store IDs in the applist, so a new Mac can install the apps | 4 | Ready for an agent |
| #738 | One set-up guide that starts from the state of the reader's Mac | 1, 3, 4, 5, 7, 8, 9 | Ready for an agent, best done last |
| #742 | `xcode` reaches the Command Line Tools without `mas` | 3 | Needs an owner decision |
| #743 | Wizard starts from an applist the person already has | 4 | Needs an owner decision |
| #744 | Wizard installs a bundle from a URL or a file | 5 | Needs an owner decision |
| #745 | Wizard lets the person untick single packages before the write | 2 | Needs an owner decision, reopens #509 |
| #746 | Drift is reported without a command | 7 | Needs an owner decision |

**Suggested order.** Fix the numbers first (#741, #734, #731), because they decide whether a new
person trusts macup. Then the small copy changes (#739, #740, #716). Then the guide (#738), so
it describes the fixed behaviour. Then the decisions and their builds.

## Outline for the set-up guide

The guide (#738) replaces the choice between Quick start, First run and the reproduce recipe
with one page that starts from the reader's situation.

1. **Which Mac do you have?** Three branches: a Mac in use (stories 1 and 2), a clean Mac
   (story 3), a new Mac with an applist or a team bundle (stories 4 and 5).
2. **Prepare the Mac.** Clean-Mac branch only: `xcode-select --install`, Homebrew from brew.sh,
   `brew install mas`, then sign in to the App Store app.
3. **Install macup.** One recommended command per branch: Homebrew where it exists, the release
   binary otherwise.
4. **Track what you have.** The wizard, what its scan covers, why dependencies are left out, and
   how to untrack later. For the dotfiles branch: put the applist in place before the first
   `macup`.
5. **Install what you track.** `--dry-run`, then `macup all install` or `macup bundle install`.
6. **Your first update.** The scope table, pins and skips, `macup undo --run`.
7. **Keep it current.** The shell notice, `macup schedule install`, `macup install-completions`,
   `macup diff` and `macup doctor`.
