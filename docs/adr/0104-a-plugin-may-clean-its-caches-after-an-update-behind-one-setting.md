# ADR 0104: A plugin may clean its caches after an update, behind one setting

> Status: accepted · Date: 2026-12-11 · Deciders: John Valai

## Context

Package managers keep old versions and download caches that grow without a limit. topgrade offers
a `cleanup` setting that runs each manager's clean command after its upgrade step. Homebrew already
runs `brew cleanup` after an install or upgrade, for the packages it touched and every 30 days for
all, unless `HOMEBREW_NO_INSTALL_CLEANUP` is set. npm, pnpm, pip and go do nothing of the kind.

A cache clean removes no package, so it changes nothing a person relies on. It costs disk reads and
can make the next install slower, because the cache has to fill again. Not every person wants that
trade.

## Decision

**`Plugin.cleanCache?()` is an optional operation, signalled by presence.** It deletes the
backend's old versions and download caches and removes no package. The first implementations are
brew (`brew cleanup`), npm (`npm cache clean --force`), pnpm (`pnpm store prune`), pip
(`pip cache purge`) and go (`go clean -modcache`). cargo has no native clean command and does not
opt in.

**One setting turns it on.** A top-level boolean applist key, `cleanCaches`, sits beside `notify`.
It is off by default. The Settings window shows it as "Clean caches after update" (ADR 0099).

**It runs after a successful update run**, once for each plugin in the run that has the operation.
A failed clean is reported as a notice line and never changes the run's exit code, because the
update itself succeeded. A dry run prints the commands it would run.

## Alternatives

- **A switch for each plugin.** More Settings rows for a choice almost nobody makes per backend.
- **A flag for each run, `update --clean`.** A scheduled run would then need the flag in its
  LaunchAgent, and the Dashboard would need a second Update button.
- **Its own verb.** The person would clean when they remember to. A clean belongs after an update,
  when the old versions it removes have just become old.
- **Rely on each backend.** Only Homebrew cleans after itself.

## Consequences

- The presence-signalled set grows by one: `cleanCache`. CONTEXT.md's Capability entry lists it.
- The applist schema gains `cleanCaches`, and the Settings window gains one row.
- `go clean -modcache` deletes every downloaded module, so the next `go install` downloads again.
  The Settings row says that caches fill again on the next install.
- A cargo user who wants this needs `cargo-cache`, which macup does not install.
