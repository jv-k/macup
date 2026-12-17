# Architecture decision records

This directory holds macup's ADRs: short records of the decisions that shape the codebase, one
file per decision. Each captures the context that forced the choice, the choice itself, the
options that lost, and what the team now lives with. The practice and the template come from the
engineering playbook this project follows, where decisions live in ADRs rather than in prose about
the code.

The rule for recording decisions is ADR 0001. A decision earns an ADR when it constrains future
work, is hard to reverse, or is the kind of thing a new contributor would otherwise have to ask
"why is it like this?". ADRs 0003 through 0008 and 0010 through 0024 backfill decisions that were
already implicit in docs/PRD.md and the code. 0009 records the Phase 2 monorepo conversion. Where
the original rationale was never written down, the ADR says so and marks the point open rather than
inventing a reason.

## How to add one

1. Copy 0000-template.md to the next number, NNNN-short-title.md.
2. Fill in Context, Decision, Alternatives, and Consequences. Keep it concise and factual.
3. Set the status (proposed, accepted, or superseded by ADR-NNNN) and the date.
4. Add a row to the table below.

To reverse or replace a decision, add a new ADR and set the old one's status to "superseded by
ADR-NNNN". Do not rewrite the old record. The trail is the point.

## Index

| ADR | Title | Status |
| --- | --- | --- |
| [0000](0000-template.md) | Template | n/a |
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions as ADRs | accepted |
| [0002](0002-no-house-stack.md) | The playbook house stack does not apply to macup | superseded by ADR-0026 |
| [0003](0003-plugin-as-host-architecture.md) | Plugin-as-host architecture | accepted |
| [0004](0004-yaml-config-source-of-truth.md) | YAML manifest as the source of truth, validated by Zod | accepted |
| [0005](0005-raw-decstbm-status-bar.md) | Raw DECSTBM status bar instead of a TUI library | superseded by ADR-0043 |
| [0006](0006-citty-cli-framework.md) | citty as the CLI framework | accepted |
| [0007](0007-bun-compile-single-binary.md) | bun build --compile for single-binary distribution | accepted |
| [0008](0008-darwin-only-scope.md) | darwin-only scope | accepted |
| [0009](0009-monorepo-structure.md) | pnpm + Turborepo monorepo, CLI under apps/cli | accepted |
| [0010](0010-execrunner-subprocess-seam.md) | ExecRunner as the single subprocess seam | accepted |
| [0011](0011-errpluginunavailable-contract.md) | ErrPluginUnavailable as the plugin availability contract | accepted |
| [0012](0012-hermetic-deterministic-testing.md) | Hermetic, deterministic testing via injected fakes | accepted |
| [0013](0013-biome-lint-format.md) | biome for lint and format | accepted |
| [0014](0014-vitest-test-runner.md) | vitest as the test runner | accepted |
| [0015](0015-tsup-npm-bundle.md) | tsup for the npm bundle | superseded by ADR-0065 |
| [0016](0016-conventional-commits-ci-gate.md) | Conventional Commits enforced in CI | accepted |
| [0017](0017-deslop-prose-gate.md) | De-slop prose gate | accepted |
| [0018](0018-release-and-distribution.md) | Release through npm with provenance and a Homebrew tap | accepted |
| [0019](0019-pinned-playwright-visual-snapshots.md) | Pinned Playwright container for docs visual snapshots | accepted |
| [0020](0020-node20-es2022-baseline.md) | Node 20 and ES2022 as the baseline | superseded by ADR-0065 |
| [0021](0021-config-path-resolution.md) | Config path resolution with XDG and legacy migration | accepted |
| [0022](0022-durable-comment-preserving-config-writes.md) | Durable, comment-preserving config writes | accepted |
| [0023](0023-semver-first-version-comparison.md) | Semver-first version comparison with a permissive fallback | accepted |
| [0024](0024-sandcastle-agent-orchestration.md) | Sandcastle for multi-agent implementation | superseded by ADR-0027 |
| [0025](0025-release-pr-ci-gate-scope.md) | Release PRs exempt from whole-history CI gates | accepted |
| [0026](0026-adopt-js-tui-stack.md) | Adopt the playbook's JS TUI utility stack | accepted |
| [0027](0027-retire-sandcastle-orchestration.md) | Retire the Sandcastle orchestration | accepted |
| [0028](0028-clack-core-subclassing-and-pin.md) | Subclass @clack/core's AutocompletePrompt, and pin core to prompts' version | superseded by ADR-0064 |
| [0029](0029-command-nouns-are-subcommands.md) | Command nouns are subcommands, not flags | accepted |
| [0030](0030-pin-is-a-version-ceiling.md) | A pin is a version ceiling, not an exact lock | accepted |
| [0031](0031-track-untrack-verbs.md) | Applist verbs are track and untrack, not add and remove | accepted |
| [0032](0032-execrunner-interface-and-path-lookup.md) | Keep the ExecRunner interface, move the PATH lookup to a leaf | accepted |
| [0033](0033-host-owns-composite-fan-out.md) | The host owns the composite fan-out; `all` honors skip and pin | accepted |
| [0034](0034-surface-unenforceable-pins.md) | Surface pins that can't be evaluated instead of silently upgrading | accepted |
| [0035](0035-subtype-aware-skip-pin.md) | Skip and pin are subtype-aware, via a backward-compatible union | accepted |
| [0036](0036-package-currency-tri-state.md) | Package currency is a tri-state (current, outdated, unknown), not a boolean | accepted |
| [0037](0037-exclude-backend-from-all.md) | Exclude a backend from `all` via `skip.all` listing plugin ids | accepted |
| [0038](0038-bundle-partial-failure-semantics.md) | A bundle install aborts on resolve, continues on install, tracks by intent | accepted |
| [0039](0039-uninstall-is-back-out-plumbing.md) | Uninstall is bundle back-out plumbing, not a user-facing verb | accepted |
| [0040](0040-operation-scoped-elevation.md) | macup never runs as root, and elevates one declared operation at a time | accepted |
| [0041](0041-bundle-schema.md) | A bundle shares the applist's package block and derives its target keys | accepted |
| [0042](0042-one-tui-design-language.md) | One TUI design language, with wizard output joining clack's gutter | superseded by ADR-0064 |
| [0043](0043-fold-live-output-into-the-gutter.md) | Fold live subprocess output into the gutter; retire the DECSTBM status bar | accepted |
| [0044](0044-selecting-an-alternate-applist.md) | Selecting an alternate applist with `--applist` | accepted |
| [0045](0045-subprocess-log-is-json-lines.md) | The subprocess log is JSON lines, written synchronously | accepted |
| [0046](0046-bundle-extends-merge-semantics.md) | Bundle `extends` flattens by union, and only pins and labels can conflict | superseded by ADR-0097 |
| [0047](0047-init-scaffolds-by-merging.md) | `macup init` scaffolds by merging, and refuses to guess under a pipe | accepted |
| [0048](0048-runjson-leaves-execrunner.md) | `runJson` leaves the `ExecRunner` interface | accepted |
| [0049](0049-manifest-subtype-table.md) | The manifest declares a subtype table, not a bare id list | accepted |
| [0050](0050-one-availability-probe.md) | One availability probe for every check-then-list site | accepted |
| [0051](0051-leaves-is-an-optional-plugin-operation.md) | `leaves` is an optional plugin operation, and `init` scaffolds from it | accepted |
| [0052](0052-install-update-continue-past-failure.md) | Install and update continue past a package failure, classify host-side, and report | accepted |
| [0053](0053-composite-is-a-host-surface.md) | The composite `all` is a host surface, closed to real backends | accepted |
| [0054](0054-verbs-are-operations-returning-data.md) | The verbs are an operations module, with the CLI tree and the wizard as consumers | accepted |
| [0055](0055-triage-labels-are-bare.md) | Triage labels are bare, matching the mattpocock/skills defaults | accepted |
| [0056](0056-dry-run-emits-the-mutation-report.md) | A dry run emits the mutation report | accepted |
| [0057](0057-bundle-preview-is-the-report-before-the-fact.md) | The bundle preview is the mutation report before the fact | accepted |
| [0058](0058-the-applist-has-one-reader.md) | The applist has one reader, and the diagnostics consume its read | accepted |
| [0059](0059-cli-surface-is-one-data-module.md) | The CLI surface is one data module, and every renderer projects from it | accepted |
| [0060](0060-notices-wrap-in-the-formatter-with-a-hanging-indent.md) | Notices wrap in the formatter with a hanging indent at the message column | accepted |
| [0061](0061-bundle-create-captures-intent-by-name.md) | `bundle create` captures intent, composes by name, and adopts nothing | accepted |
| [0062](0062-bundle-name-resolves-nearest-first.md) | A bare bundle name resolves nearest-first, and the applist beats the bundles directory | accepted |
| [0063](0063-bundle-update-reconciles-up.md) | `bundle update` reconciles up, and removal is an opt-in prune | accepted |
| [0064](0064-opentui-dashboard-replaces-the-wizard.md) | An OpenTUI dashboard replaces the wizard, and the command line stays append-only | accepted |
| [0065](0065-compiled-binary-is-the-only-artefact.md) | The compiled binary is the only artefact, and npm installs it through a launcher | accepted |
| [0066](0066-dashboard-tests-run-under-bun-test.md) | Dashboard render tests run under bun test, and everything else stays on vitest | accepted |
| [0067](0067-no-ai-surface-json-is-the-agent-interface.md) | macup carries no AI surface, and `--json` is the interface for agents | accepted |
| [0068](0068-applist-writes-return-the-save-outcome.md) | Applist writes return the save outcome as data, and reads still throw | accepted |
| [0069](0069-self-update-delegates-and-replaces-only-an-unowned-binary.md) | `self-update` delegates to the install channel, and replaces only a release binary no manager owns | accepted |
| [0070](0070-npm-packages-are-staged-from-the-private-workspace-package.md) | The npm packages are staged from the private workspace package, and the launcher names itself to the binary | proposed |
| [0071](0071-the-release-writes-the-homebrew-formula-into-the-tap.md) | The release writes the Homebrew formula into the tap | proposed |
| [0072](0072-a-ref-keeps-the-kind-its-plugin-reports.md) | A ref keeps the kind its plugin reports, and `kindForName` names it for an explicit install | accepted |
| [0073](0073-list-all-opens-the-applist-to-mark-tracked-rows.md) | `list --all` opens the applist to mark the tracked rows | accepted |
| [0074](0074-package-identity-is-an-optional-manifest-rule.md) | `packageIdentity` is an optional manifest rule, and the applist keeps the user's spelling | accepted |
| [0075](0075-elevates-names-each-verb-and-the-host-wraps-its-commands-in-sudo.md) | `elevates` names each verb on its own, and the host wraps that verb's commands in `sudo -n` | accepted |
| [0076](0076-outdated-changes-links-come-from-an-optional-plugin-lookup.md) | `outdated --changes` links come from an optional plugin lookup, one link per package | accepted |
| [0077](0077-an-update-defers-a-package-whose-app-is-open.md) | An update defers a package whose app is open, and quits an app only on a person's yes | accepted |
| [0078](0078-undo-run-reverts-an-update-run-through-an-optional-plugin-rollback.md) | `undo --run` reverts an update run through an optional plugin rollback, from a run record kept apart from the applist | accepted |
| [0079](0079-a-scheduled-run-is-a-launchd-agent-that-logs-and-notifies.md) | A scheduled run is a launchd agent that runs `outdated`, logs, and notifies | accepted |
| [0080](0080-state-yaml-is-a-record-list-the-bundle-verbs-write-under-a-lock.md) | `state.yaml` is a versioned record list that the bundle verbs write under a lock, and `doctor` reports bundle drift without repairing it | accepted |
| [0081](0081-macup-draws-its-own-prompts-and-depends-on-no-clack-package.md) | macup draws its own prompts and spinner, and depends on no clack package | accepted |
| [0082](0082-the-bundle-build-settles-thirteen-gaps-the-bundle-adrs-left-open.md) | The bundle build settles thirteen gaps that the bundle ADRs left open | accepted |
| [0083](0083-a-changes-answer-can-be-a-title-and-outdated-lists-pending-system-updates.md) | A changes answer can be a title, and `outdated` lists pending system updates | accepted |
| [0084](0084-a-plugin-declares-its-own-dashboard-check-time-limit-in-its-manifest.md) | A plugin declares its own dashboard check time limit in its manifest | accepted |
| [0085](0085-init-and-diff-compare-against-one-tracked-set-by-claim.md) | `init` and `diff` compare against one tracked set, by claim | accepted |
| [0086](0086-json-owns-stdout-at-the-print-seam.md) | JSON owns stdout at the print seam | accepted |
| [0087](0087-an-install-or-update-is-one-run-planned-then-applied-in-the-plugin-layer.md) | An install or update is one run, planned then applied in the plugin layer | accepted |
| [0088](0088-one-completion-model-behind-the-shell-renderers.md) | One completion model behind the shell renderers | accepted |
| [0089](0089-a-bundle-package-is-translated-only-in-the-bundle-package-module.md) | A bundle package is translated only in the bundle package module | accepted |
| [0090](0090-app-store-state-records-carry-the-app-id-and-the-same-package-rule-compares-ids-first.md) | App Store state records carry the app id, and the same-package rule compares ids first | accepted |
| [0091](0091-the-dashboards-keys-are-one-key-map.md) | The Dashboard's keys are one key map | accepted |
| [0092](0092-a-plugin-verb-declares-its-subtype-default-and-one-module-reads-its-command-line.md) | A plugin verb declares its Subtype default, and one module reads its command line | accepted |
| [0093](0093-every-reader-and-bundle-plan-judges-standing-through-one-adopted-set.md) | Every reader and every bundle plan judges standing through one adopted set | accepted |
| [0094](0094-a-plugin-may-declare-an-info-operation-and-the-info-verb-runs-it.md) | A plugin may declare an info operation, and the info verb runs it | accepted |
| [0095](0095-starter-bundles-ship-in-the-binary-on-the-lowest-rung.md) | Starter bundles ship in the binary, on the lowest rung of the ladder | accepted |
| [0096](0096-the-first-run-wizard-is-a-dashboard-window.md) | The first-run wizard is a Dashboard window | accepted |
| [0097](0097-bundles-are-stand-alone.md) | Bundles are stand-alone, and `extends` leaves the product | accepted |
| [0098](0098-the-dashboard-checks-for-a-newer-macup-as-it-opens-and-offers-it-as-a-button.md) | The Dashboard checks for a newer macup as it opens, and offers it as a button | accepted |
| [0099](0099-a-person-disables-a-plugin-in-the-applist-and-settings-edits-it.md) | A person disables a plugin in the applist, and the Settings window edits it | accepted |
| [0100](0100-the-dashboard-takes-layout-h.md) | The Dashboard takes layout H: a breadcrumb, folder tabs and one Actions row | accepted |
| [0101](0101-mas-7-elevates-install-and-update-and-the-dashboard-runs-commands-with-no-terminal.md) | mas 7 elevates install and update, and the Dashboard runs commands with no terminal | accepted |
| [0102](0102-prune-is-a-plugin-verb-the-host-derives-from-track-and-uninstall.md) | Prune is a plugin verb the host derives from track and uninstall | accepted |
| [0103](0103-macup-asks-before-it-removes-unneeded-dependencies.md) | macup asks before it removes unneeded dependencies | accepted |
| [0104](0104-a-plugin-may-clean-its-caches-after-an-update-behind-one-setting.md) | A plugin may clean its caches after an update, behind one setting | accepted |
| [0105](0105-macup-remnants-moves-app-remnants-to-the-trash.md) | `macup remnants` moves app remnants to the Trash | accepted |
| [0106](0106-a-dry-run-store-writes-nothing.md) | A dry-run store writes nothing | accepted |
| [0107](0107-the-dashboard-searches-the-tabs-plugins-and-installs-and-tracks-a-result.md) | The Dashboard searches the tab's plugins, and installs and tracks a result | accepted |
| [0108](0108-a-spinner-or-step-leaves-no-line-when-it-succeeds.md) | A spinner or step leaves no line when it succeeds | accepted |
| [0109](0109-the-shortcuts-bar-leaves-out-keys-a-cap-shows.md) | The shortcuts bar leaves out keys a cap shows | accepted |
| [0110](0110-the-dashboard-names-the-open-tab-and-the-line-count-once.md) | The Dashboard names the open tab once, and counts lines only when they scroll | accepted |
