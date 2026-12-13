# macup docs

This index lists the contributor docs. One fact has one home; everything else links to it.
The user-facing docs site lives in `apps/docs/content/docs/`.

## Spec and PRD

What macup does and why, with acceptance conditions.

- [PRD.md](PRD.md): the product requirements, scope, and acceptance for the CLI.
- [features/](features/README.md): one testable requirements file per shipped feature.
- [../CONTEXT.md](../CONTEXT.md): the domain glossary, the words to use and to avoid.
- [ux/new-user-stories.md](ux/new-user-stories.md): new-user stories for install and package tracking, with the gaps each one shows.

## Reference

Lookup material: contracts, manifests, and the command surface.

- [../apps/cli/plugins/README.md](../apps/cli/plugins/README.md): the plugin authoring contract (the
  `Plugin` shape, manifest fields, error handling, pins and skip).
- The CLI `--help`: run `macup --help` for the live command, flag, and subcommand
  reference. It is generated from the plugin manifests, so it stays in step with the code.

## How-to

Task-oriented steps for getting something done.

- [Quick start](../README.md#quick-start): the common flows (dashboard, list outdated,
  update everything, track and pin packages, config status, restore a backup).
- [CODING_STANDARDS.md](CODING_STANDARDS.md): the code, test, and pull-request rules.
- [agents/](agents/): how coding agents use the issue tracker, triage labels, and domain docs.

## Strategy

How the project decides what to test and how.

- [TESTING_STRATEGY.md](TESTING_STRATEGY.md): the testing approach across unit,
  integration, and regression layers.
- [qa/](qa/): manual proof scripts that stay out of `pnpm test`, such as the
  `self-update` end-to-end runs in `qa/self-update/`.

## Decisions

The decision trail. One numbered record per significant decision: context, decision,
alternatives, consequences.

- [adr/](adr/): the Architecture Decision Records.
- [research/](research/): primary-source investigations that feed a decision.

## Templates

Starting points for new docs. Copied verbatim from the engineering playbook.

- [templates/feature-spec.md](templates/feature-spec.md): a feature spec.
- [templates/design-doc.md](templates/design-doc.md): a design doc, reviewed before build.
- [templates/prd.md](templates/prd.md): a product or feature PRD.

## Working notes

Specs and plans produced during feature work.

- [superpowers/specs/](superpowers/specs/): design specs from feature work.
- [superpowers/plans/](superpowers/plans/): implementation plans from feature work.
