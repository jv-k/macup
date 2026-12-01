# ADR 0066: Dashboard render tests run under bun test, and everything else stays on vitest

> Status: accepted · Date: 2026-12-01 · Deciders: John Valai

## Context

vitest is the test runner (ADR 0014), and the suite is hermetic: injected fakes, no live
subprocess (ADR 0012). vitest runs its workers on Node.

ADR 0064 adds a dashboard on OpenTUI. OpenTUI provides `createTestRenderer()`, which renders into
memory and returns character frames, with mock keys and a mock mouse. It still loads the native
library, so on Node it needs 26.4 and `--experimental-ffi`. ADR 0065 makes Bun the runtime macup
ships on. A dashboard test on Node would exercise an FFI backend no user runs.

The prototype for ADR 0064 used the test renderer under Bun to capture frames and to press keys,
and it worked without a terminal.

## Decision

Tests that render the dashboard run under `bun test`, with `createTestRenderer()` and frame
snapshots. Every other test stays on vitest. The split follows the surface: a test that imports
OpenTUI is a Bun test, and no vitest test may import it.

The dashboard tests live in their own directory, outside vitest's include globs, and CI runs both
runners on every push. The dashboard gets its data through the operations module, so its tests
use the same fakes as the vitest suite, such as the FixtureExecRunner, and stay hermetic.

This amends ADR 0014. vitest is no longer the only runner.

## Alternatives

- **vitest on Node 26.4 with `--experimental-ffi` in the worker arguments.** One runner. It
  tests an experimental backend that differs from the shipped one, and it ties the whole suite's
  Node version to OpenTUI.
- **Move the whole suite to `bun test`.** One runner on the shipped runtime. It rewrites a large
  working suite and its mocks for no gain on the command line path, and it is a bigger change
  than the dashboard needs. It stays open for later.
- **Test the dashboard only through a pseudo-terminal.** Closest to a real session. It is slow,
  reads escape sequences where a frame would do, and fails for reasons that are hard to read.

## Consequences

- Two runners and two snapshot formats. A contributor must know which one a test belongs to, and
  the directory answers that.
- `pnpm test` and CI must run both, and a failure in either fails the build.
- Logic the dashboard needs that does not render, such as which rows a view holds, belongs in
  plain modules tested under vitest, so the Bun suite stays small.
- Frame snapshots change on any layout edit. They are the check for an OpenTUI upgrade, so they
  are reviewed and not regenerated blindly.
