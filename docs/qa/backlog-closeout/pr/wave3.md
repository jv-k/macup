Wave 3 of the backlog close-out plan (`PLAN.md`). This branch carries the release work as code only. No release is cut here.

## What is in it

- #247 (PR #270): the compiled binary is the only artefact, and npm installs it through a launcher (ADR 0065).
- #255 (PR #276): the Homebrew tap formula, and the release step that updates it.

Closes #247
Closes #255

## Checks

`pnpm lint && pnpm typecheck && pnpm test` pass on the branch tip `c3b33c4`: 111 test files passed, 1461 tests passed, 8 skipped.

## Left for the maintainer

- Add `NPM_TOKEN` and `HOMEBREW_TAP_DISPATCH_TOKEN`, set the repository variable `RELEASE_ENABLED=true`, and cut a release.
- Check `npm install -g macup` and `brew install jv-k/tap/macup` on a clean machine.
\
\#\#\ Note\ for\ landing\
\
This\ branch\ numbers\ its\ new\ ADRs\ from\ 0070\,\ and\ so\ do\ the\ other\ wave\ branches\ \(\#294\,\ \#289\,\ \#277\,\ \#315\,\ \#313\)\.\ Renumber\ the\ ADRs\ of\ whichever\ branch\ lands\ later\,\ and\ run\ \`pnpm\ adr\:check\`\.\

## Note for landing

This branch numbers its new ADRs from 0070, and so do the other wave branches (#294, #289, #277, #315, #313). Renumber the ADRs of whichever branch lands later, and run `pnpm adr:check`.

https://claude.ai/code/session_01H9P8oHnUmJujPsWU1Rb32e
