# ADR 0067: macup carries no AI surface, and `--json` is the interface for agents

> Status: accepted · Date: 2026-12-02 · Deciders: John Valai

## Context

Two opposite AI features were open at once. PR #57 put an LLM inside macup: `macup advise` sent the outdated list to a provider and printed recommendations, with three provider adapters, a `macup settings` command and two new applist keys. Issue #38 put macup inside someone else's LLM: `macup mcp` would run a Model Context Protocol server with one tool for each plugin operation.

The wayfinder map #92 existed to choose between them. PR #57 was closed when its branch fell 417 commits behind `main`, so "embed" now means a fresh build. The five tickets that asked how PR #57 should ship (#94 to #98) lost their subject with it.

Embedding means macup owns provider adapters, keys, prompts, a data egress boundary and tests for a nondeterministic call. `docs/TESTING_STRATEGY.md` and the FixtureExecRunner assume deterministic subprocesses. An MCP server means a second, typed surface over the same operations that the command line already exposes, kept in step with it by hand.

An agent can already drive macup. Every verb is a command, `--json` gives structured output on a clean stdout, `--dry-run` previews a mutation, and exit codes are stable (PRD goal G5, ADR 0052, ADR 0056).

## Decision

macup embeds no LLM and ships no MCP server. The supported interface for an agent is the command line with `--json`, `--dry-run` and the documented exit codes.

Work that makes that interface better is in scope: a JSON document for every mode of every verb, one document on stdout, and exit codes that follow one rule. Work that adds a provider, a prompt, a key or a protocol server is out of scope.

## Alternatives

- **Embed an advisor (PR #57).** It adds three moving SDKs, an egress boundary that only a README sentence enforced, and a feature that was off by default behind two switches. The map's own note applies: a feature that needs two switches to activate has unproven value.
- **Ship an MCP server (#38).** It gives a typed contract, but every tool repeats a command that `--json` already serves, and an assistant with a shell can run those commands today. It also adds a long-running server mode to a tool that otherwise runs and exits.
- **Do both.** It carries both costs and no shared code beyond the operations module.

## Consequences

- #92, #93 and #38 close with this decision. #94 to #98 close as moot.
- A gap in `--json` is now a defect in the agent interface, not a nicety. #181 (a dry run under `--json` emits no document) is the first such gap.
- ADR 0086 makes the print seam the one module that keeps stdout to the JSON document under `--json`.
- A third party can still write an MCP wrapper over the command line. macup does not own it.
- No provider key, prompt or model name appears in the applist schema, the settings or the docs.
- Reversing this needs a new ADR that answers the questions #92 left open: the egress boundary and what enforces it, and how a nondeterministic call is tested.
