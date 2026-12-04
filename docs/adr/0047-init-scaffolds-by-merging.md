# ADR 0047: `macup init` scaffolds by merging, and refuses to guess under a pipe

> Status: accepted · Date: 2026-07-27 · Deciders: John Valai

## Context

A new user's machine already has the packages they care about. Making them type that list back into `applist.yaml` by hand is the worst possible first impression, so bare `macup init` scans the machine and writes what it finds (#14).

Two things were already settled and constrain this. The verb is shared: `macup init <shell>` emits shell integration (#24), and bare `macup init` is the scaffolder. The namespace note in the issue and a reserved branch in `init.ts` both said so before this landed. And every plugin already reports what it has installed through `list()`, so detection needs no new per-backend knowledge; it asks the registry and files each answer under the applist key that plugin's `track` verb would have written to.

What was open: what to do when an applist already exists, and how to behave when nobody is there to answer a prompt.

## Decision

**Merge, do not replace.** An existing applist holds pins, skip lists, and comments. Those are the parts a person typed, and the only parts a scan cannot regenerate, so overwriting the file would destroy exactly the information that has value. `init` adds the detected names to the existing document. Names already tracked are filtered out before anything is staged, so a second run is a genuine no-op: it neither churns the file nor trips the prompt, because there is no change to guard.

The issue says "prompts before overwriting an existing config". Merging serves that intent better than the literal reading: the prompt still guards touching a populated applist at all, and what it guards is now a safe operation rather than a destructive one.

**Prompt only when there is something to lose.** A first run into an empty applist writes without asking, because asking would make the common path tedious for no benefit. A populated applist prompts.

**Under a pipe, refuse rather than guess.** `docs/CODING_STANDARDS.md` forbids prompting when stdin is not a TTY, which leaves two options for a populated applist in a script: proceed silently, or fail. Failing is right. Silently rewriting a config inside someone's cron job is the kind of thing that gets discovered weeks later. `--force` is the explicit way to say yes in advance, and the refusal message names it.

**`--dry-run` prints the plan and does not open the store.** Not merely "does not save": opening it is itself a write, because `ConfigStore.load()` migrates a pre-1.x applist in place and takes a backup while doing so. The only way to honour "executes nothing, no exceptions" is to leave the file alone entirely, so the dry-run path is handed a store stand-in whose methods throw if anything reaches them.

**One broken backend does not sink the scan.** A machine without `mas` is the ordinary case, not an error: an unavailable backend is recorded and stepped over, matching how the composite `all` isolates per-backend failure (ADR 0037). A backend that is present but whose listing errors goes to stderr instead, since that is a real fault rather than an absence, and a script should see it.

## Alternatives

- **Replace the applist wholesale**, the literal reading of "overwriting". Rejected: it destroys pins, skip lists, and comments, which is the one thing the user cannot get back from a rescan.
- **Replace only the package-list keys, keep pins and skip.** Closer, but it still silently drops a tracked package the backend no longer reports (uninstalled temporarily, or a name that changed), and explaining which parts survive is harder than "it adds what it found". Rejected as the default; the amendment below offers it as an opt-in.
- **Prompt even on an empty applist.** Consistent, and tedious on the path almost everyone takes once.
- **Proceed silently under a pipe.** Fewer moving parts, and the failure mode is a rewritten config nobody asked for. Rejected on that alone.
- **`--yes` instead of `--force`.** Same meaning; `--force` matches how the rest of the CLI spells "I know, do it anyway".
- **Detect by shelling out to each backend directly**, rather than through `list()`. Rejected: it would duplicate parsing every plugin already owns, and would need editing for every new plugin, the opposite of the one-file-plus-one-line rule in `CLAUDE.md`.

## Consequences

`init` is now cheap to recommend as the first command a new user runs, and safe to re-run: it converges rather than churning.

Because the guard is keyed on packages already tracked, an applist holding only pins, skips, and comments is written to without a prompt. Merging makes that safe (none of it is touched), so the guard is about modifying a list someone curated rather than about the file existing.

It inherits one awkward interaction with ADR 0044. `macup --applist work.yaml init` fails, because a named applist that does not exist is an error there, and `init` is precisely the command whose job is to populate a new one. The workaround is one command (`touch work.yaml`), and carving out an exception would mean weakening a rule that exists to catch typos. Worth revisiting if it annoys anyone in practice.

Scaffolding originally tracked everything installed, which for Homebrew meant the dependency closure: a real run on the author's machine tracked 364 packages, 263 of them brew formulas, most pulled in by other formulae. Filtering to what the user chose needs per-backend knowledge (`brew leaves`), a plugin-contract question rather than a scaffolder one, so it was tracked as #128 and settled in ADR 0051: a plugin that can tell a chosen install from a dependency declares `leaves()`, and `init` scaffolds from that.

Merging also means `init` can only grow the applist. Uninstall something and re-run, and its entry stays. That is the deliberate cost of never destroying hand-written content, but it does mean `init` converges upward rather than to current system state, which is not what "pre-populated with what's currently installed" implies on a second run. An opt-in prune is the missing half: see the amendment below (#127).

## Amendment: `--prune` is the opt-in other half (2026-09-15, #127)

The argument against replacing the package-list keys was that a backend which momentarily fails to report a package would silently cost the user that entry. That is an argument about the default. It does not carry over to a flag the user has asked for, provided the flag cannot do the one thing the argument fears.

**`macup init --prune` untracks, under the keys the scan covered, the names the scan did not find.** The scan now records those keys (`DetectionPlan.scanned`): every key whose listing succeeded this run, including one that came back empty. The record is per key, not per backend. A backend that was unavailable has no scanned keys at all, so a machine without `mas` cannot lose its App Store list. A listing that errored leaves its own key out and no other, so brew's formulas can be pruned on a run where its casks listing broke, and the casks are left alone. Entries under an unscanned key are never consulted. An empty listing over a covered key is a real answer, though, and everything tracked there is treated as stale. When no key was covered at all, `--prune` says so rather than leaving "nothing to write" to imply "nothing to prune".

**"Not found" means not installed, compared by package (updated 2026-12-03, #170, #178).** The scan files leaves (ADR 0051), but a formula the user tracked on purpose can also be a dependency of another, and it is installed though it is not a leaf. So the scan a prune runs on also records each key's full listing (`list()`) where it files leaves, and a tracked name is stale only when that listing lacks it. When the full listing fails, the key is left uncovered rather than judged by its leaves. Names compare by the package they denote, through the plugin's `packageIdentity` beside `compareVersions` on the manifest (ADR 0074): brew lists a tapped formula or cask as `foo`, so a tracked `user/tap/foo` is neither stale nor added again as `foo`. The merge uses the same match. The applist keeps the user's spelling, and a prune untracks the spelling the applist holds.

**It has a confirmation of its own.** A tracked-but-not-installed entry can be intent rather than drift (CONTEXT.md, Tracked vs Installed), so the prune prints what it would untrack, by key, and asks. It asks regardless of what the applist held before, because unlike the merge there is always something to lose. Under a pipe it refuses and names `--force`, the same spelling the merge uses, and `--force` answers both questions at once: `--prune --force` is what a script says, and a user who adds `--force` for the merge has also said yes to the prune, which the help text for both flags spells out. Declining the prune leaves the merge's answer standing, so the two questions are independent.

**It is an untrack, nothing more.** Pins and skip entries for a pruned name stay, exactly as `macup <plugin> untrack` leaves them. Removing a pin is a separate decision the user can take with `unpin`.

**Under `--dry-run` it names the entries it would untrack (updated 2026-12-03, #171).** The dry run still never loads the store, because `load()` can migrate and back up the file. It reads the tracked names through the store's read, which never migrates or writes (ADR 0058), and prints the entries by key in the lines the live prompt prints, or a no-op line when there are none. The applist and its directory are byte-identical afterwards. A file that would fail to load fails the dry run the same way. This replaces the first version of the amendment, which named only the keys because no read that does not write existed yet.

Alternatives considered for the amendment:

- **Report instead of act**: `init` lists tracked-but-not-installed entries and suggests `untrack` commands. Safe, and leaves 364 entries' worth of typing to the user, which is the problem `init` exists to remove.
- **Fold into `check` or `doctor`** as a drift diagnostic. Arguably where "the applist disagrees with the machine" belongs, and worth doing as well. But a diagnostic still leaves the fix manual, and the issue's own framing (#127, and the paragraph above) is that `init` should be able to converge to the machine, not only upward.
- **Fold the prune into the merge prompt** as one question. Fewer prompts, and a "yes" that both adds and removes is easy to give for the adds and regret for the removes.

## Amendment: the merge and the prune read the tracked set by claim (2026-12-04, #433)

The merge and the prune compare the scan against the tracked set with its adopted bundles, not against the applist's own lists. The merge adds no name that a bundle claims, the prune untracks only names that the applist claims, and an unresolved bundle withholds the adds. [ADR 0085](0085-init-and-diff-compare-against-one-tracked-set-by-claim.md) records the decision.
