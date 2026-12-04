# ADR 0085: `init` and `diff` compare against one tracked set, by claim

> Status: accepted · Date: 2026-12-04 · Deciders: John Valai

## Context

`macup diff` and bare `macup init` read one comparison between a scan and the tracked set (CONTEXT.md, Drift). Before #433 each verb gave it a different tracked set. `diff` opened the bundle view (#81), so an adopted bundle's packages counted as tracked. `init` compared against the literal store, so it added every installed leaf that the applist's own lists lacked. On one machine the two verbs disagreed: with `bundles: [dev]` and dev holding `git`, `diff` reported nothing untracked for `git`, and `init` copied `git` into `brew.formulas`. `keepReason` then kept that copy past a bundle back-out as "tracked in the applist", so a package that only the bundle had placed outlived it.

`init` kept the literal store for removal safety: a prune that read the view could try to untrack a bundle's package. The commit that set that rule is in no tag, so no released applist holds such copies, and nothing needs a migration.

A package can be in the tracked set for more than one reason. `claimsOn` (`src/bundles/adopted.ts`) already names them: `applist` for a literal entry, then each adopted bundle that lists the package, in `bundles:` order. `keepReason` and the doctor bundle check read it. The remedy for a tracked package that is not installed depends on who claims it. `macup <id> install` writes no provenance (ADR 0039), so a later back-out keeps the package as "not installed by macup". `macup bundle update <ref>` places each absent package with provenance (ADR 0063).

Plain verbs resolve bundles offline (ADR 0082 decision 5). An uncached remote bundle on a new machine is dangling, and with no last-known set it contributes no packages. ADR 0047 makes `init` the first command on a new machine, so this case is common.

## Decision

**One tracked set for both verbs.** The Drift module, `src/plugins/drift.ts`, takes the scan and a tracked store that can name the claims on each name. `diff` and bare `init` both give it the bundle view. The adapters are the bundle view, the literal store and a test object. The callers keep the reads and the warnings, and the module stays in-process.

**`init` adds by claim and prunes by claim.** Bare `init` treats an adopted bundle's packages as tracked, and it adds only names that nothing claims. Adds and removals still go through the literal store. `--prune` untracks only names that the applist claims, and it says nothing about a name that only a bundle claims. An explicit `macup <id> track` can still copy a bundle's name into the literal list.

**The prompt guard counts literal names.** The question before `init` modifies a populated applist (ADR 0047) still counts the applist's own entries only, because those are what a person curated. `--dry-run` keeps its reads and its output.

**An unresolved bundle withholds the adds.** When an adopted bundle is dangling and has no last-known set, its packages are in neither side of the comparison, so any name the scan found may be one of its own. Bare `init` then adds nothing. The tracked view prints the dangling line once with its fix, and `init` prints one line that says it added nothing and why. `--prune` still runs, with its own prompt, because it touches only names the applist claims. The run exits 1, and it keeps an exit code that the tracked view already set. `macup diff` lists such a bundle as unresolved, the way it lists an unavailable backend. An unresolved bundle is not drift by itself, and while one is listed the closing line does not say a plain "No drift".

**The remedy follows the claim.** For a tracked name that is not installed, `macup diff` prints `install` and `untrack` lines only for a name the applist claims. Each bundle that claims a missing name adds one `macup bundle update <ref>` line under that name's key. A name that both claim gets the applist lines and the bundle line. `diff` prints no per-package drop command for a bundle claim.

**`diff --json` names the claims.** Each tracked-but-not-installed entry gains an additive `claims` array, with `applist` first and then bundle references. Untracked entries do not change. The report also lists each unresolved bundle with its reference and reason. Every existing field stays, as ADR 0067 requires.

## Alternatives

- **Keep `init` on the literal store.** The two verbs would go on disagreeing about one machine, and `init` would go on copying bundle packages into the applist, where they outlive a back-out.
- **A `--flatten` flag that copies bundle packages into the applist.** It names a rare want as a default path. `macup <id> track` already copies one name on purpose.
- **Warn and proceed on an unresolved bundle.** On a new machine with an uncached remote bundle, `init` would copy every package the bundle holds into the applist, which is the defect this ADR removes, on the path ADR 0047 makes most common.
- **Drop only the `untrack` line for a bundle claim.** `install` would still be offered, and a direct install writes no provenance (ADR 0039), so the next back-out keeps the package.
- **A `bundle remove` remedy.** `bundleFile` in `src/bundles/edit.ts` refuses a spec, path, URL, inline definition or cached remote, and a parent bundle's package is not in the child's file, so the line would often name a command that fails.
- **No JSON change.** A script would see a missing name with no way to tell which remedy applies, and ADR 0067 makes a gap in `--json` a defect.

## Consequences

`init` and `diff` agree about one machine, and the rules live in one module with its own suite (`test/unit/plugins/drift.test.ts`). A bundle's packages stay the bundle's, so a back-out removes what only the bundle placed.

A new machine with an uncached remote bundle gets an `init` that adds nothing and exits 1 until the bundle resolves. The dangling line names the fix (`macup bundle fetch <ref>`), and a second `init` then adds only what nothing claims.

A user who wants a bundle's package in the applist as well has to say so with `macup <id> track`.

The `diff` remedies and the JSON `claims` arrive after the `init` change, in a later pull request under #433. This ADR records both, so the later change needs no new decision.
