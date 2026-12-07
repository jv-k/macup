# ADR 0068: Applist writes return the save outcome as data, and reads still throw

> Status: accepted · Date: 2026-12-02 · Deciders: John Valai

## Context

ADR 0054 made the verbs an operations module and said of it: "Failure stays a throw." That was written for `listPackages`, a read.

#143 then moved the applist verbs (`track`, `untrack`, `pin`, `unpin`, `skip`, `unskip`) into the same module. Each one stages a change on the store, calls `save()`, and returns `ApplistWriteResult<T>`: the change and the backup path, or `{ saved: false, error }` when `save()` throws. The consumer in `commands/from-manifest.ts` prints `error: failed to save <verb> changes (<message>)` and sets `process.exitCode = 1`.

So one module holds two failure conventions, and only a JSDoc comment says why. The review of #143 named three things that needed a record (#218):

1. Writes return a failure while reads throw one.
2. `writeApplist` catches every throw from `save()`, including the typed `ErrInvalidConfig` from the store's validate-on-write refusal. The same class thrown one line earlier by `store.skip()` inside `stage()` escapes.
3. The consumer hard-codes exit code 1, where `docs/CODING_STANDARDS.md` says exit codes come from `MacupError#exitCode`.

The behaviour is not new. It was carried over from the `trySave` helper that the command factory had before #143.

## Decision

This amends ADR 0054 for the applist write verbs only.

- **A write returns its save outcome as data.** When `save()` fails, the change was staged but not persisted, and `writeApplist` discards it from the store before it returns. The note below records this correction (2026-12-07, #625). The consumer owes the user a line that names the verb, and an error boundary does not know the verb. The result carries both facts.
- **A read still throws.** `listPackages` and the tracked reads keep ADR 0054's rule.
- **The catch covers `save()` and nothing else.** A throw from `stage()` means the request was refused before any change was staged: an invalid pin, an unknown key. That is a usage or config error with its own typed class and exit code, and it goes to the error boundary. A throw from `save()` means a staged change could not be persisted, whatever the class. The two are different events, so the same error class is handled in two ways on purpose.
- **A failed save exits 1.** The consumer sets the code because the failure reached it as data, not as a `MacupError`. Exit 1 is the general failure code, and it is the code `trySave` used. The coding standard's rule applies to errors that are thrown.

No code changes with this ADR.

## Alternatives

- **Throw a typed `ErrSaveFailed` that carries the verb.** One convention for the module, and the exit code would come from the error class. But the error boundary would then need the verb-specific wording, and the staged change (which names were added, which were already there) would be lost to the consumer that reports it.
- **Catch `stage()` too.** Every failure would be data. But a refused request has staged nothing, and the consumer's "failed to save" line would be false for it.
- **Let `ErrInvalidConfig` from `save()` escape.** The typed class would keep its own exit code. But the user would see the generic config error with no verb in it, after a command that looked like it had worked up to that point.

## Consequences

- A new applist verb in the operations module returns `ApplistWriteResult<T>` through `writeApplist`. It does not add a third convention.
- The bundle verbs that write `bundles:` (ADR 0041) are applist writes and follow this rule.
- A reader of `operations.ts` finds the reason here. The `ApplistWriteResult` JSDoc can point at this ADR.
- The exit code of a failed save is fixed at 1 by the consumer. A later need for a distinct code means a typed error and a new ADR.

## Note: a failed save discards the staged change (2026-12-07, #625)

The Decision first said that when `save()` fails, the in-memory document already holds the staged change. That stopped being true with #530. `writeApplist` now calls `ConfigStore.discard()` when `save()` throws, and `discard()` parses the document again from the text the store last read or wrote. So once `writeApplist` returns `{ saved: false, error }`, the store no longer holds the staged change, and a later `save()` cannot write it. The decision itself stands: the save outcome is still data, the catch still covers `save()` alone, and the consumer still exits 1.
