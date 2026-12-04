# Transitive `@throws` in JSDoc

The JSDoc `@throws` rule (the coverage test and `docs/CODING_STANDARDS.md`) counts only a `throw` in a function's own body. It does not follow calls into helpers, and it will not.

## Why this is out of scope

A plugin method such as `check: defaultCheck(...)`, `brew.leaves` or `system.install` can throw through a helper that it calls. The method has no `@throws` of its own, and the test does not ask for one. That is deliberate.

The throws that a caller must handle belong to the contract, and the `Plugin` interface in `apps/cli/src/plugins/types.ts` already documents them: `check()` throws `ErrPluginUnavailable`, and the mutate methods throw `ErrMutateFailed`. The host reads the interface, not each plugin. A tag on every implementation would repeat the interface in each plugin file, and a copy can drift from the interface.

To follow calls, the test would need one of two designs. It could follow helpers in the same file only, which still misses imported helpers such as `defaultCheck`. Or it could resolve every call through the TypeScript checker, which makes the test slower and harder to maintain for little gain.

## The rule that applies

- A function that throws in its own body carries `@throws`.
- A plugin method that throws only through a helper relies on the `@throws` of the `Plugin` interface method that it implements.

## Prior requests

- #287: "JSDoc @throws rule misses methods that throw through a helper"
