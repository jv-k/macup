# ADR 0095: Starter bundles ship in the binary, on the lowest rung of the ladder

> Status: accepted · Date: 2026-12-07 · Deciders: John Valai

## Context

The first-run wizard (#509) offers a person bundles to install before they have written one. The
owner's decisions on #509 (2026-12-07) name three starter bundles, `cli-essentials`, `web-dev` and
`design`, that ship with macup so they install by name with no file and no network fetch. The
wizard lists them, and `macup bundle install <name>` reaches them like any other bundle.

ADR 0062 fixed the bare-name ladder as inline, file, then cached remote, nearest first, and made a
shadow a warning that never aborts. A definition macup carries is a fourth source of a bare name,
and it has to sit somewhere on that ladder. The compiled binary has no Node (ADR 0065) and no
install directory macup can read from at runtime, so the definitions have to be part of the
program itself.

## Decision

**Three starter bundles ship as source in `apps/cli/src/bundles/starter.ts`**, each the text of a
bundle file, so tsup and `bun build --compile` carry them with the rest of the code and the bundle
parser checks them as it checks a file. The names were checked against Homebrew and the App Store
when written: the `docker` cask is now `docker-desktop`, and ColorSlurp is App Store id 1287239339.

**They sit on the lowest rung: inline, file, cached remote, then built in.** Anything the person
has under the same name wins, with ADR 0062's shadow warning naming the starter as the loser. A
person customises a starter by writing `bundles/<name>.yaml`, and `bundle add` and `bundle remove`
refuse a starter, as they refuse a cached copy, and point there.

**`extends` reaches a starter.** ADR 0062 kept `extends` off the cache because a cache entry can
vanish. A starter cannot vanish while the same macup runs, so a hand-written bundle may extend
`cli-essentials`. A starter is a legal parent for `bundle create` for the same reason.

**`bundles:` records a starter by its bare name**, as it records an inline or file hit, and
`state.yaml`'s last-known set records its source as `built-in` with the name as origin.
`bundle list` and its `--json` rows show the source as `built-in`.

**The Dashboard's BUNDLES tab lists a starter only once the applist adopts it**, and then with the
`built-in` source. The tab is where a person works on their own bundles, and three rows nobody
chose would push those down on every machine. The wizard (#509) is where a person picks a starter.
(Amended below, #675: the tab lists every starter, adopted or not.)

## Alternatives

- Starters above the cache, below the file. A `bundle fetch` of a same-named remote would then
  lose to the starter without the person choosing that, where the fetch was the act that asked for
  it.
- Starters as YAML assets read from disk at runtime. The compiled binary has no asset directory,
  so the two install paths would need two loaders.
- Seeding the starters into the bundles directory on first run. They would become the person's
  files, shadow every later macup's starters, and leave files nobody wrote.
- Keeping `extends` off the starters, as it is kept off the cache. The reason for that rule does
  not hold for a definition that ships in the program.
- Listing every starter in the BUNDLES tab, as `bundle list` does. It puts the same three rows
  above a person's own bundles on every machine, and takes the tab's empty state away. (Taken
  after all, amended below, #675.)

## Consequences

`bundle list` is never empty, since the three starters always appear, and `bundle list --names`
and the shell completions offer them.

A starter's contents change only with a macup release. A person who adopted one sees the change
as a moved bundle on the next run after an upgrade, through ADR 0063's warning, and takes it with
`bundle update`.

ADR 0062 is amended: its ladder gains the built-in rung, and CONTEXT.md's bundle definition gains
a fourth source.

## Amendment: the BUNDLES tab lists every starter (2026-12-07, #675)

The decision above kept a starter off the Dashboard's BUNDLES tab until the applist adopts it. A
person who never ran the wizard then had nowhere in the Dashboard to find a starter or preview
what it installs.

The tab now lists all three starters with the `built-in` source whether or not the applist adopts
them (#675). `loadBundles` no longer filters the catalog, so every bundle `bundle list` shows has a
row, beside the adopted references the catalog does not hold. An unadopted starter reads `Not
adopted`, as an unadopted file does, and its install preview is the way to try one. While macup
ships starters, the tab is never empty, so its empty state no longer shows.

Alternatives considered: keep the filter and point the empty state at `bundle list`. Rejected
because the tab is where a person previews and installs a bundle, and a starter they cannot see
there is one they cannot preview there.

## Note: no bundle extends a starter (2026-12-08, #693)

ADR 0097 removes `extends`, so the rule that let it reach a starter bundle no longer applies, and
`bundle create` captures an adopted starter as its packages. A starter stays on the lowest rung of
the ladder for `bundles:` and `bundle install`.
