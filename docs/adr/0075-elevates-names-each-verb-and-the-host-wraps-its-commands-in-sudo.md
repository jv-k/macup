# ADR 0075: `elevates` names each verb on its own, and the host wraps that verb's commands in `sudo -n`

> Status: accepted · Date: 2026-12-03 · Deciders: John Valai

## Context

ADR 0040 decided that macup never runs as root and elevates one declared operation at a time: the
manifest names the operations, the host pre-authorizes with `sudo -v` before any output pane
exists, and the command runs as `sudo -n` through `ExecRunner`. It left three things to the build
(#119): what an operation name means to the host, how the host gets `sudo -n` onto a command the
plugin issues without the plugin calling `sudo`, and what pre-authorization does with no terminal.

The first consumer is `system`. Its `install()` and `update()` both call one helper that runs
`softwareupdate --install`. The triage brief for #119 proposed declaring `elevates: ['install']`
and letting that one entry cover both verbs, since they share the helper.

## Decision

**An entry in `elevates` names a mutating verb the host calls, and each verb is named on its own.**
The host decides elevation when it is about to call a verb, so it checks that verb's name and
nothing else. `system` declares `['install', 'update']`. One entry covering both would need a rule
the manifest does not show, and ADR 0040's audit property is that a reviewer reads the whole
elevated surface off the declarations. The type is a closed union, `'install' | 'update'`, and the
App Store back-out adds `'uninstall'` when that method exists.

**The host wraps the verb's runner.** For a declared verb, `applyRefs` hands the plugin a context
whose `exec` is an `ElevatedExecRunner` over the run's own runner, which turns each command into
`sudo -n <command>`. Every command the verb issues runs as root, so a plugin keeps an elevated verb
to the commands that need it. `check()`, the `list()` snapshots and the health check keep the plain
runner.

**Pre-authorization depends on the terminal.** With a terminal, the host runs `sudo -v`, which
prompts. Without one it runs `sudo -n -v`, which never prompts and succeeds only where no password
is needed, a cached credential or a NOPASSWD rule. An unattended run degrades and does not hang.

**A refusal is data.** The verb is not called, every ref it would have acted on fails with sudo's
reason, and every other target in the run still runs. The report and exit code then follow the
ordinary rules: a failed package exits non-zero. A verb that needs root and reaches `applyRefs`
with no authorization at all fails the same way, so a consumer that forgets to pre-authorize can
never run a command bare.

## Alternatives

- **`elevates: ['install']` covering `update` because they share a helper.** Shorter, but the host
  cannot see that the helper is shared, and a reader of the manifest would think `update` runs
  unprivileged.
- **Tag each exec call with its operation and elevate per call.** Narrower, but the host must
  pre-authorize before the verb runs and cannot know which tagged calls the verb will make, so it
  would need a verb-to-operation map in the manifest as well.
- **Always run `sudo -v`, terminal or not.** With no terminal `sudo -v` fails, so the outcome is
  the same, except where a NOPASSWD rule or askpass helper exists. `-n` states the intent and
  cannot block.

## Consequences

- The elevated surface is the union of `elevates` lists across `BUILTIN_PLUGINS`. The elevation
  surface test in `apps/cli/test/integration/plugins/uninstall.test.ts` holds the current list:
  `system`'s install and update, and `appstore`'s uninstall.
- A plugin whose elevated verb also issues a query runs that query as root. Split the query into an
  unelevated verb or the probe if that matters.
- The fixture runner proves the shape of the calls. Whether `softwareupdate` accepts a `sudo -n`
  invocation, and what Apple silicon's volume-owner credential (`--user`, `--stdinpass`) adds,
  is checked on real hardware.

## Amendment: a command's env goes through sudo as `env KEY=VALUE` (2026-12-04, #396)

sudo's default `env_reset` drops the environment sudo was started with. The App Store plugin runs
every `mas` command with `MAS_NO_AUTO_INDEX=1`, which switches off mas v6's auto-indexing hook, and
the App Store back-out (#343) runs `mas uninstall` under elevation. Handed to the `sudo` process,
that variable never reaches `mas`, so the elevated removal would run with the hook on and print its
per-app warnings.

**`ElevatedExecRunner` carries `opts.env` through sudo as arguments.** A command with an env runs
as `sudo -n env KEY=VALUE <command>`, one assignment per key in the order given, and a command with
no env keeps `sudo -n <command>`. The `sudo` process itself gets no env, since sudo would drop it.
This holds whatever a check on real hardware finds about the default sudoers (#290), because the
argv form does not depend on `env_reset`, `env_keep` or `setenv`.

Alternatives considered for the amendment:

- `sudo -n --preserve-env=KEY <command>`, or sudo's own `KEY=VALUE` arguments. sudoers refuses
  both for a variable outside `env_keep` unless the rule carries `SETENV` or allows `ALL`, so the
  outcome would depend on the machine's sudoers.
- `sudo -E`. It keeps the whole user environment under root, which widens what runs as root
  beyond what the plugin asked for.

Consequences: the values are on the command line, so they show in `ps`, in the `--debug` trace and
in the subprocess log, through the same redaction as any argument. A plugin must not pass a secret
in the env of an elevated verb. sudo now runs `env`, not the command, so a sudoers rule scoped to one
binary (a NOPASSWD rule for `mas`) does not match an elevated command that has an env. The
pre-authorization's cached credentials still cover it, so this matters only to an unattended run
that relies on such a rule. The dry-run note and the plugin docs still say `sudo -n <command>`,
which stays true of the shape.
