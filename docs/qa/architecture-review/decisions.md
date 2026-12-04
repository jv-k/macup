# Architecture review: grilling decisions

Derived from `architecture-review-20261204-0054.html` in this folder. The user chose to explore all ten candidates, one at a time. Each entry is a settled decision. Nothing here is implemented yet.

## Candidates 1 and 2: Install run / Update run, with the Backend batch

### Round 1 (product)

1. A Dashboard update holds back open apps (ADR 0077) and writes a Run record (ADR 0078). Amend both ADRs to name the Dashboard.
2. ALL-tab `U` matches `macup all update`: everything outdated that skip, pin and `skip.all` allow. A backend tab's `U` stays scoped to tracked packages.
3. Every surface reports all withheld buckets (held by a pin, pin not enforceable, skipped), as `macup <plugin> update` does. This closes the ADR 0034 gap in `all update` and the Dashboard.
4. The upgrade phase of `macup bundle update` joins the same run: it holds back open apps and writes a Run record. Record this in an ADR 0063 amendment.

### Round 2 (shape and rules)

5. Two-phase interface. Plan returns the run as data: refs and before listing per backend, withheld buckets, `skip.all` exclusions, open apps, deferred packages and a count. The caller prints, confirms and offers the quit (command layer, ADR 0054). Apply takes the authorize, Run record and progress adapters and runs the batches. Plan also takes an optional listing per backend (the Dashboard passes its table listing) and refs, so a formula and a cask with one name stay apart.
6. One order for every run: plan (with the open-app hold-back), the caller's prompts, one authorization, then the Run record over only the refs that will run, then the backend batches. Amend ADR 0078 lines 37-39.
7. The Backend batch takes an injected after-lister and a health-check flag from the caller. It returns the PluginRun and the after listing. The default lister is the probe with the verb's list options. The Dashboard passes checkBackend, and the bundle code passes a full listing.
8. On a single-backend run, an unavailable backend still throws (ADR 0052 rule 5). A failed planning or after-batch listing becomes a failed backend in a printed report, text or `--json`, with exit 1 (rules 4 and 7).

### Round 3 (module shape and name)

9. One module, two plans: `planInstallRun` and `planUpdateRun` return one run-plan type, and one `applyRun` serves both. The per-verb facts stay in `MUTATE_VERBS`.
10. Placement: `src/plugins/run.ts`, with the Backend batch (`runBatch`) beside `applyRefs` in `operations.ts`. `PluginRun`, `DeferredPackage` and `dryRan` move down from `commands/mutation-report.ts`. `composite-mutate.ts` is deleted. Update the module list in `docs/CODING_STANDARDS.md`.
11. Name: "Install run / Update run" and "Backend batch". Retire Job, ConstituentPlan and ConstituentOutcome. CONTEXT.md is updated (marked planned), and "Run record" and "Dashboard" are sharpened.
12. Dry run is one policy flag that the run module owns. Plan still probes and finds open apps. Apply skips authorize, record and verify, and returns which backends would elevate. The adapters never see the flag.

ADRs this candidate needs: a new ADR (next free number) for the plan-then-apply run, its order and its placement, which amends ADR 0054. Amendments to ADR 0077, ADR 0078 (Dashboard, and the record after the authorization) and ADR 0063 (bundle update joins the run).

### Round 4 (tests and order)

13. Replace, don't layer. One suite at the run's interface drives plan and apply over fake plugins with FixtureExecRunner (lsappinfo, sudo, osascript), a spy Run record and a temp applist, with one case per rule (ADR 0033, 0034, 0037, 0040, 0052, 0056, 0077, 0078). The rule cases in `composite-mutate.test.ts`, `update-defer` and `update-run-record` go. Each surface keeps its flag, prompt, rendering, exit-code and `--json` tests. The `operations-mutate` and `open-apps` tests stay.
14. Four PRs: (1) Backend batch, which fixes the lost report. (2) the run for `macup <plugin>` and `all`, with the new ADR. (3) the Dashboard on the run, with the ADR 0077 and 0078 amendments. (4) the bundle update upgrade phase, with the ADR 0063 amendment. PR 1 starts after #399 merges or rebases onto it.

Candidates 1 and 2: settled.

## Candidate 3: Bundle package module

Correction to the report: storing the listed App Store name in the Last-known set is not safe. Fresh records are built offline from the label, so the bundle would look Moved on every run, and `bundle update --prune` would remove an app the bundle still lists.

1. Every bundle surface, the BUNDLES tab included, picks a bundle pin by one rule: the applist beats a bundle, a nearer bundle beats its parents, a subtype pin beats a flat pin, and a pin matches by Package identity. CONTEXT.md "Pinned" is sharpened.
2. A state.yaml record for an App Store app carries an optional id. Two records are one package when their ids match. Without an id, the old name rule applies. No state version bump (ADR 0080 allows a new field). Needs a new ADR that amends ADR 0080. CONTEXT.md gains "Package identity".
3. Scope stops at the bundle surfaces: bundle install, update, diff and uninstall, the bundle parts of the tracked view, the BUNDLES tab and doctor. File one new issue for the host paths that match by spelling (tracked scoping in `list` and `update`, the pin lookup, the main tab's tracked rows).
4. One row type for a bundle package (target, ref, state record, pin, the bundle that listed it), built by one path from a resolved bundle or a Last-known set. Callers ask a few questions: the listed row for a package, the ref for a record, the record for a listed ref, the applist key for a record. `samePackage` stays in `state.ts` as the record rule.
5. Placement: new `src/bundles/package.ts`. It reads the subtype table only through `plugins/subtype-table.ts`, which gains two reverse lookups (applist key to manifest, kind to subtype). These lookups also serve candidate 10. One identity-rule constructor, not two.
6. Name: `BundlePackage`, after the two clashing `BundlePackage` types are deleted. CONTEXT.md gains "Bundle package". The stale "not yet in the code" line under Bundles is fixed.
7. Tests: one table-driven vitest suite at the module's interface (brew, appstore and npm manifests plus the fake subtyped plugin) replaces `resolved-packages.test.ts`. Fix `dashboard-load.test.ts:41`, add a both-pins case for the tab, and add a back-out case for a relabelled App Store app.
8. Two ADRs, each with its own PR. One names `bundles/package.ts` as the only place a bundle package is translated (amends ADR 0041's "each verb owns a small translation", adds a Consequences line to ADR 0049). The other records the App Store id in state records (amends ADR 0080).
9. After epic #402 lands, fix first: (1) the BUNDLES tab's pin rule, with tests at the tab's loader. (2) the module and its suite, moving install, update, diff, uninstall, the adopted set, the tracked view and create onto it. (3) the tab and doctor. (4) the App Store id with its ADR. Candidate 8 builds on the module.

Candidate 3: settled.

## Candidate 4: Command nouns once

1. `macup logo` keeps its scale as a `[scale]` positional declared on the surface. The error text stops naming `--logo`.
2. citty's per-noun `--help` shows the surface's one description. First reconcile each pair and keep the accurate fact (check gains "or uncheckable").
3. Each noun becomes a `build<Noun>Command(deps)` factory that spreads a surface helper `nounCommandDef(name)` and owns only `run`, as plugin verbs use `commandDefOf`. The 11 ActionCommand classes, the trigger arg and `subCommandFromAction` go.
4. New `src/commands/nouns.ts` exports `nounCommands(deps)`. main.ts spreads it into the root under its error boundary.
5. A hand-written `NounName` union in surface.ts, typed onto each entry. The factory map is keyed by every noun except `version` and `help`, so a missing factory fails typecheck.
6. Tests: one noun block in `surface-projections.test.ts` (keys equal the dispatched nouns, each description and args equal its entry, bundle's verbs equal `BUNDLE_VERBS`) replaces `config-description.test.ts`. `undo-run.test.ts` parses against `UNDO_ARGS`. A new runMain regression test covers `macup logo 0.5` and `logo --help`.
7. One PR, ordered commits: the projection test (red), the helper and `nouns.ts`, the conversions, the deletions, then the ADR amendments and CONTEXT.md.
8. Dated Amendment sections on ADR 0029 (ActionCommand and the adapter retired, which now lives in main.ts) and ADR 0059 (nouns are projected like verbs).
9. CONTEXT.md gains "Command noun". The code keeps the names `TOP_LEVEL_COMMANDS` and `TopLevelCommand`.
10. Start after epic #402's integration branch merges to main. Candidate 5's model PR builds on the new noun shape.

Candidate 4: settled.

## Candidate 5: Completion model

Corrections to the report: the `all` gap started in c9391a3 (#140), not ab6fabb. It is wider than stated, because the Homebrew formula generates its completions with `macup completions`. There are more disagreements than the card listed (one-letter aliases in zsh only, noun flags at different positions per shell).

1. Parser wins, copy stays: every shell offers exactly what the command line accepts at each position (`all`, the shell names, a noun's flags at every position after the noun). Each shell keeps its current description text.
2. The completions module adds `all` itself. Amend ADR 0053 (each surface adds the composite) for completions.
3. Two steps: first one `completionScript` entry point that owns the generator map and adds `all`, then a shell-neutral model that the three renderers read.
4. Interface: `completionScript(shell, registry)` in `src/completions/index.ts`. The model goes in `completions/model.ts`, and the renderers stay in `zsh.ts`, `bash.ts` and `fish.ts`. One `resolveShellArg` in `commands/shell.ts` replaces the two copies. `installCompletions` keeps only the path and the `.zcompdump` clean-up.
5. The model is a tree keyed by word path. The root holds the plugin ids (with `all`), the nouns and the global flags. Each verb node holds its flags and its first-slot name lookup. Lookup helper syntax stays in each renderer.
6. PR 1 (the narrow entry point, `all` inside, `resolveShellArg`, a test that both commands emit the same script) ships now, before the first release. PR 2 (the model, the renderers, the bash and fish shell names, the test replacement, the ADR) follows after #400 and after candidate 4.
7. A new ADR records the model and the rule "completions offer what the parser accepts, the copy does not change". A dated amendment to ADR 0053 records that the completions module adds `all`.
8. The model holds raw text. Each renderer escapes every quoting context it writes (zsh: single quotes, `_values` brackets, `_describe` colons. fish: every `-d`). One fixture with `' " \ $ [ ] :` goes through each renderer and its syntax check.
9. Tests: model tests over a fixture registry (real backends, a synthetic plugin, `all`, the bundle verbs, the shell nouns) replace the per-shell regexes in `completions.test.ts` and the shells block in `surface-projections.test.ts`. Each renderer gets a coverage test. bash is also driven through its real completion function. shellcheck and `zsh -n` stay. The regression test calls `completionScript` instead of the generators.

Candidate 5: settled.

## Candidate 6: Dashboard key map

Corrections to the report: the running-verb defect shows in the gallery frame "drawer, a verb running", not in the `verbs.test.tsx` snapshot. On the bundles tab the gate drops r, i, u and x (U was never a key there). Two more live disagreements: drawer focus passes other keys to the table but shows only drawer hints, and o works on the doctor tab but its hints omit it. The key lists sit in `.tsx` files that import OpenTUI, so they must move to a `.ts` module before vitest can reach them.

1. While a verb runs, the hint line hides the keys the Dashboard ignores and keeps tab, the arrows, /, a, o, ? and q.
2. Narrow key map: the mode as data, one stack of modal or pass-through layers, and bindings (key, liveness, action, hint word, help text), behind `route(mode, key)`, `hints(mode)` and `helpGroups()`. The body and title stay in app.tsx. The row budgets go to size.ts (#399 Part 4).
3. File a new ready-for-agent issue. Build it after epic #402 merges to main.
4. Every hint line comes from what its mode answers to: q in the untrack confirmation, o on the doctor tab, tab in an open bundle, and the table's live keys after the drawer's own when the drawer has the scroll keys. Only hints change, not behaviour.
5. Pure router: `route(mode, key)` returns an action as data. The React hooks keep their state, and one dispatcher in app.tsx carries out each action.
6. Name: `src/dashboard/keymap.ts`. CONTEXT.md gains "Key map" under Surfaces.
7. The bundles list, the open bundle and the bundle preview become layers (cursorKey and BUNDLE_KEYS become bindings, with the running gate and #400's y-confirm). The search overlay stays one modal layer that passes keys to its hook. `overlayHints` moves to a `.ts` file.
8. Tests: vitest table tests on `route`, `hints` and `helpGroups`, plus a sweep over every mode and key (every hinted key routes to an action, every routed key has a help row), replace the bun tests that check only routing or hint text. Bun keeps the gallery and one key path per layer.
9. A new ADR: the Dashboard's keys are one key map that the key handling, the hint line and the help read. It records the hint rule, the modal and pass-through layers, and the rejected drift test. It cites ADR 0059, ADR 0064's key-map amendment and ADR 0066.
10. Three PRs: (1) `keymap.ts`, the global keys, the table layer and the running gate. (2) the filter, confirm, help, drawer and doctor layers, with the help derived. (3) the bundles and preview layers after #400's y-confirm, with `overlayHints` in a `.ts` file.

Candidate 6: settled.

## Candidate 7: Drift

Corrections to the report: `tracked-verbs.test.ts:115-128` does drive `init --prune` with an adopted bundle. The gap is init's add side, diff with a bundle, and `tracked-store.ts` (no direct test). The claim primitive already exists (`claimsOn` in `bundles/adopted.ts`). `macup <id> install` is not a good remedy for a bundle-only name either: it writes no Provenance, so a later back-out keeps the package.

1. Bare init treats an adopted bundle's packages as Tracked. It adds only names nothing claims, and `--prune` untracks only names the applist claims. Needs a new ADR and a dated note on ADR 0047. CONTEXT.md "Drift" is sharpened.
2. When an adopted bundle resolves to nothing (dangling, no Last-known set), bare init adds nothing, prints the dangling line once with its fix (`macup bundle fetch` for a remote), and exits 1. `--prune` still runs. `macup diff` lists that bundle as unresolved.
3. For a tracked-but-not-installed name that only a bundle claims, `macup diff` prints `macup bundle update <ref>`. A name the applist and a bundle both claim prints the applist lines and the bundle line.
4. The Drift module takes the scan plus a tracked store that can name each name's claims (adapters: the bundle view, the literal store, a test object). It returns per key the untracked names, the missing names with claims, the covered-key guard, init's additions and prunable names, and a remedy per claim. Callers keep the reads and the warnings. In-process.
5. Each tracked-but-not-installed entry in `macup diff --json` gains an additive `claims` array (`applist` first, then bundle refs). Untracked entries do not change. The report also lists unresolved bundles. CONTEXT.md gains "Claim".
6. Placement: `src/plugins/drift.ts`, with detection moved from `commands/init-scaffold.ts` to `src/plugins/detect.ts`. This closes #399 part 9.
7. Tests: a new in-process suite at the Drift interface takes over the comparison rules and replaces the hand-built `runInitScaffold` cases. One entry-point bundle case each for init's add side and diff's remedy.
8. One new ADR covers both init and diff (one tracked set, the unresolved-bundle rule, the remedies, the JSON claims), with a dated pointer note on ADR 0047.
9. After epic #402 merges, three PRs: (1) move detection, add Drift and the view's claims, replace the tests, output unchanged. (2) init reads the claims, plus the ADR and CONTEXT.md. (3) diff's remedies and JSON claims. #399 parts 6 and 9 move to this work.

Candidate 7: settled.

## Candidate 8: Adopted set

Corrections to the report: the adopted set always resolves offline and never takes a remote mode. Only a bundle verb's target can fetch. The file list also needs `bundles/install.ts`, `bundles/backout.ts`, `dashboard/open.tsx`, `dashboard/session.ts` and `cli/bootstrap.ts`. `bundle diff` throws on a dangling adopted bundle, where the BUNDLES tab and doctor degrade it.

1. The adopted set resolves offline and reads state.yaml once per run, then judges in memory: the Last-known lookup, Moved, Surplus, claims, keep reasons, and the "without" and "with-fresh" views. `adoptedWithout`, `surplusOf`, `keepReason`, `adoptedWithFresh` and `bundle diff`'s own Moved check go. Doctor keeps the residue probe.
2. Opening the set takes a source (bundle list and definitions) and the machine (env, home, cwd, exec, plugins). Two source adapters: the loaded config store, and one literal-store helper over a read-only applist (the #399 part 6 helper, built by whichever of candidates 7 and 8 lands first). Doctor gets a cwd in its deps.
3. Each bundle plan carries the adopted set it was judged against. Apply reuses it.
4. The Dashboard opens the set again after each bundle verb and rebuilds its tabs, tracked rows and plans from it. One round reads one set. Warnings print only at the first open.
5. `macup bundle diff` on a Dangling adopted bundle degrades to its Last-known set with the dangling warning (ADR 0082 decision 5). CONTEXT.md gains "Dangling".
6. The set's one read of state.yaml is also the writers' plan-time state, through a write accessor that throws today's error on a damaged file. The read under the State lock stays separate (ADR 0080).
7. The module grows in `src/bundles/adopted.ts` and keeps the name "adopted set". It takes the open function, keep reasons, Surplus and the views from `machine.ts`. `tracked-store.ts` keeps the tracked view, the warnings and the print-once wiring. CONTEXT.md gains "Adopted set".
8. Tests: one suite at the set's open function (bundle sandbox, offline fixture runner) replaces the Surplus and keep-reason cases in the caller suites. One cross-surface test checks that `bundle diff`, the BUNDLES tab, doctor and the list marker name the same Surplus. Each caller keeps one rendering case. `residueStillInstalled` and its test go.
9. A new ADR: every reader and every bundle plan judges standing through one adopted set, opened once per run and once per round on the Dashboard. It cites ADR 0054, 0063, 0080 and 0082 decision 5.
10. After candidate 3 and epic #402 merge, four PRs: (1) the open function and the literal-store helper (if candidate 7 has not built it), every reader opening through them, no behaviour change. (2) the act side. (3) the Dashboard round and the ADR. (4) the `bundle diff` degrade.

Candidate 8: settled.

## Candidate 9: JSON owns stdout

Corrections to the report: on the integration branch `suppressBar` is at `bootstrap.ts:314`. Three stdout writes no route guards: the applist-migration notice, the stream sink at a terminal, and the prompts. Plugin verbs already reject an undeclared flag (#395), so the stray-flag case is now only #404 and #405. open-apps does not call `routeOutput`.

1. Under `--json`, every human line goes to stderr and none is dropped. The bundle verbs print their preview on stderr. CONTEXT.md gains "Human line".
2. Bootstrap's raw-argv read is the only reading of `--json`. Verbs ask the output seam whether to build the document. `args.json` stays declared for help, completions and parsing.
3. Under `--json`, streamed backend lines, query notices and prompts also go to stderr, even at a terminal.
4. Bootstrap sets the json bit once as module state at the `ui/log` print seam, like the theme and the frame. CliDeps does not change. The ADR records this exception to "no command reaches for a global".
5. Under `--json`, `print` writes to stderr, and a new `printDocument` is the only write to stdout. `routeOutput`, bundle-act's printer, bundle-confirm's ternary, the spinner skips in outdated and diff, and bootstrap's Logger switch go. Doctor keeps its silent Logger. CONTEXT.md gains "JSON document".
6. The bit and `printDocument` live in `ui/log.ts` beside `print` and `printErr`, in the slot #399 part 2 frees.
7. Tests: one surface-driven test runs every `--json` verb in `surface.ts` through runMain with a faked terminal. It asserts one JSON document on stdout and the human lines on stderr, and fails when a `--json` verb has no scene. It replaces the routing halves of the per-verb tests and `json-output.test.ts`. A unit test covers the seam. Hand-built-deps tests that pass `--json` get a fixture helper that sets the bit, or move to runMain.
8. After epic #402 merges, three PRs: (1) the surface-driven test and `suppressBar` from `--debug` or `--json`. (2) the bit and `printDocument`, every caller moved (including `undo --run --json` from #401 part 4), `routeOutput`, bundle-act's printer and the Logger switch deleted. (3) the stream sink and the prompts to stderr.
9. A new ADR records the whole rule. It cites ADR 0056 rule 6, ADR 0067, ADR 0042's JSON note and ADR 0064's module state.

Candidate 9: settled.

## Candidate 10: Subtype default

Corrections to the report: the `--subtype casks foo` bug is already fixed on the integration branch (PR #407), not yet on main. The full three-way rule is in ADR 0049's last Consequences bullet. bundle add and remove are a third caller. The per-verb help calls `--formula` "the default" on list and pin/skip, where it is not. A probe confirmed the leak for a non-brew subtyped plugin.

1. `macup brew install` and `macup brew update` keep acting on the first subtype when no flag is given. The parity gap with the Dashboard and `all update` is a separate product change.
2. Each plugin verb's Subtype default (every, first or flat) is a field on the verb catalogue in `cli/surface.ts`. The argument reader and the help copy read it. ADR 0059 gets an amendment line. CONTEXT.md gains "Subtype default", and "Subtype" now says the flag is optional.
3. Each verb's `--help` projects its shortcut-flag copy from its Subtype default. `--formula` is "the default" only on install, update, track and untrack. The `macup brew list` help example says it shows every subtype.
4. One call, `readVerbArgs(plugin, verb, { args, rawArgs })`, returns the subtype and the names and throws a usage error on every argument error. It absorbs the subtype resolver, both literal-name re-checks, #407's name reader and the names check. The dead usage branches go.
5. `bundle add` and `bundle remove` resolve their target key through the same module with an explicit "first" default, and drop their hand-copied lookup. The old helpers become private.
6. A new ADR records the catalogue field and the one reader that throws a usage error. ADR 0049 and ADR 0059 each get an amendment line.
7. Name: `src/commands/verb-args.ts`, exporting `readVerbArgs`. `commands/subtype.ts` is deleted.
8. Tests: table tests on `readVerbArgs` with a synthetic alpha/beta manifest replace `test/unit/subtype-from-args.test.ts`. One tree-level case drives `list --beta` and `pin --beta`. The shared fixture keeps brew's flag names. The regression tests stay.
9. After epic #402 merges, two PRs from main: (1) the catalogue field, `verb-args.ts`, the run-body calls, bundle add and remove, the tests, the ADR and the CONTEXT.md term, with no change in brew behaviour. (2) the help copy.

Candidate 10: settled.

## Filing and run order

1. File one new epic with one ready-for-agent sub-issue per candidate. Each sub-issue holds its decisions and PR slices from this log. Candidate 5's PR 1 gets its own issue now, outside the epic.
2. Run order after epic #402 merges, by dependency:
   1. Candidate 2: Backend batch (candidate 1's PR 1).
   2. Candidate 3: the BUNDLES tab pin fix, then the Bundle package module.
   3. Candidate 4: Command nouns.
   4. Candidate 7: Drift. Its PR 1 builds the literal-store helper.
   5. Candidate 8: Adopted set.
   6. Candidate 1: PRs 2 to 4 (the run, the Dashboard, the bundle update upgrade phase).
   7. Candidate 9: JSON document.
   8. Candidate 10: Subtype default.
   9. Candidate 5: PR 2 (the completion model).
   10. Candidate 6: Key map.
3. Each candidate's new ADR takes the next free number when it lands. `pnpm adr:check` gates the numbering.
4. Follow-up answers after the drafts were checked against main on 2026-12-04:
   1. Candidate 2: `all` verifies each backend right after its own batch, so its output order changes. Accepted. Candidate 1's new ADR records it.
   2. Candidate 4: "stand-alone command" leaves the Command noun Avoid list, because the help and the docs use it.
   3. Candidate 8: `bundle diff` on a Dangling bundle with no Last-known set shows no rows, warns, and exits 1.
   4. Candidate 10: the help-copy PR fixes both the `macup brew list` and the `macup brew list --all` examples.

## Filed

Filed on 2026-12-04 as epic #427. Sub-issues in run order: candidate 2 #430, candidate 3 #431, candidate 4 #432, candidate 7 #433, candidate 8 #434, candidate 1 #435, candidate 9 #436, candidate 10 #437, candidate 5 #438, candidate 6 #439. Outside the epic: candidate 5's PR 1 #428, and the host identity paths #429 (needs triage).
