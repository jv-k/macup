/**
 * `macup bundle <verb>`: the noun's citty subcommands, built from
 * `BUNDLE_VERBS` in the surface module (ADR 0059), and the verbs that render
 * what the bundle operations return (ADR 0054).
 *
 * `list`, `show` and `export` read offline and probe nothing (ADR 0057,
 * ADR 0082 decision 5). `create` writes one bundle file and never opens the
 * applist for writing (ADR 0061). The verbs that act live in `bundle-act.ts`,
 * and `diff` lives in `bundle-diff.ts`. {@link UNBUILT_BUNDLE_VERBS} is empty
 * now that every verb is built.
 *
 * @module
 */

import { access, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { CommandDef } from 'citty';
import { defineCommand } from 'citty';
import { type CatalogEntry, catalogNames, listBundles } from '../bundles/catalog';
import {
  type CaptureRow,
  type CreatePlan,
  capturedPins,
  checkBundleName,
  createDocument,
  planBundleCreate,
} from '../bundles/create';
import { bodyDocument, documentText } from '../bundles/document';
import {
  type BundleSource,
  type ResolvedBundle,
  classifyReference,
  lookupName,
  resolveBundle,
} from '../bundles/resolve';
import { starterBundleText } from '../bundles/starter';
import { BUNDLE_VERBS, type BundleVerbName, nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { atomicWriteFile } from '../config/store';
import { ErrBundleNotFound, ErrUsage, MacupError } from '../errors';
import * as logui from '../ui/log';
import { isCancel } from '../ui/prompt';
import {
  type BundleHandler,
  type ReadSetup,
  addVerb,
  fetchVerb,
  installVerb,
  readSetup,
  removeVerb,
  uninstallVerb,
  updateVerb,
  warnAll,
} from './bundle-act';
import { type BundlePrompts, LIVE_PROMPTS } from './bundle-confirm';
import { diffVerb } from './bundle-diff';
import { pad, sourceLine } from './bundle-render';

/**
 * The bundle verbs whose handler is not built yet. Each would exit with a
 * usage error. The bundle surface is whole, so the list is empty, and a test
 * holds it there.
 */
export const UNBUILT_BUNDLE_VERBS = [] as const satisfies readonly BundleVerbName[];

export type { BundlePrompts } from './bundle-confirm';

type BuiltVerb = Exclude<BundleVerbName, (typeof UNBUILT_BUNDLE_VERBS)[number]>;

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

function sourceLabel(source: BundleSource): string {
  switch (source.kind) {
    case 'inline':
      return 'inline';
    case 'cache':
      return `cached ${source.origin}`;
    default:
      return source.kind;
  }
}

// ─── list ────────────────────────────────────────────────────────────────────

/** One `bundle list --json` row. */
interface ListRow {
  readonly name: string;
  readonly source: BundleSource['kind'];
  readonly path?: string;
  readonly origin?: string;
  readonly shadowed: boolean;
  readonly adopted: boolean;
  readonly description?: string;
  readonly problem?: string;
}

function listRow(entry: CatalogEntry): ListRow {
  const { source, ...rest } = entry;
  return {
    ...rest,
    source: source.kind,
    ...(source.kind === 'inline' || source.kind === 'built-in' ? {} : { path: source.path }),
    ...(source.kind === 'cache' ? { origin: source.origin } : {}),
  };
}

function renderCatalog(entries: readonly CatalogEntry[], color: boolean): string {
  const p = logui.paint(color);
  if (entries.length === 0) {
    return logui.info(
      'No bundles. Write one with `macup bundle create <name>`, or fetch one with `macup bundle fetch <ref>`.',
    );
  }
  const nameW = Math.max(6, ...entries.map((e) => e.name.length)) + 2;
  const sourceW = Math.max(6, ...entries.map((e) => sourceLabel(e.source).length)) + 2;
  const lines = [
    `  ${logui.header('bundles', entries.length, color)}`,
    p.muted(`    ${pad('Bundle', nameW)}${pad('Source', sourceW)}Status`),
  ];
  for (const [i, e] of entries.entries()) {
    const name = e.shadowed ? p.muted(pad(e.name, nameW)) : pad(e.name, nameW);
    const state = e.adopted
      ? p.good(`${logui.GLYPHS.success} Tracked`)
      : p.muted(`${logui.GLYPHS.unmarked} Not tracked`);
    lines.push(`    ${name}${p.muted(pad(sourceLabel(e.source), sourceW))}${state}`);
    if (e.shadowed) {
      const winner = entries.slice(0, i).find((w) => w.name === e.name && !w.shadowed);
      lines.push(
        logui.trace(`shadowed by the ${winner ? sourceLabel(winner.source) : 'nearer'} definition`),
      );
    }
    if (e.problem !== undefined) lines.push(logui.traceError(e.problem));
  }
  const adopted = entries.filter((e) => e.adopted).length;
  const shadowed = entries.filter((e) => e.shadowed).length;
  lines.push('');
  lines.push(
    // A zero count says nothing, so only the counts that hold a bundle show.
    [
      p.bold(plural(entries.length, 'bundle')),
      ...(adopted > 0 ? [`${adopted} tracked`] : []),
      ...(shadowed > 0 ? [`${shadowed} shadowed`] : []),
    ]
      .join(', ')
      .replace(/^/, '  '),
  );
  return lines.join('\n');
}

// Every bundle the read setup can reach, as `bundle list` lists them.
function catalogOf(setup: ReadSetup): Promise<CatalogEntry[]> {
  return listBundles({
    definitions: setup.applist.bundleDefinitions,
    applistPath: setup.applistPath,
    adopted: setup.applist.bundles,
    bundlesDir: setup.bundlesDir,
    cacheDir: setup.cacheDir,
  });
}

async function listVerb(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const setup = await readSetup(deps);
  const entries = await catalogOf(setup);
  // The shells' lookup: one name per line and nothing else (ADR 0082 decision 9).
  if (args.names === true) {
    for (const name of catalogNames(entries)) process.stdout.write(`${name}\n`);
    return;
  }
  if (logui.isJsonOutput()) {
    logui.printDocument(entries.map(listRow));
    return;
  }
  logui.print(renderCatalog(entries, deps.color));
}

// ─── show and export ─────────────────────────────────────────────────────────

/**
 * The definition as written: a file or a cached remote as its bytes, an
 * inline body serialized as a bundle file (ADR 0082 decision 10), and a
 * starter bundle as the text macup carries (ADR 0095).
 */
async function definitionText(resolved: ResolvedBundle): Promise<string> {
  if (resolved.source.kind === 'inline') return documentText(bodyDocument(resolved.body));
  if (resolved.source.kind === 'built-in') return starterBundleText(resolved.name);
  return readFile(resolved.source.path, 'utf8');
}

/** @throws ErrBundleNotFound when a bare name reaches no bundle. */
async function resolveOffline(args: ParsedArgs, deps: CliDeps): Promise<ResolvedBundle> {
  const setup = await readSetup(deps);
  const ref = String(args.name);
  // A bare name no source has is a name to correct, not a broken applist (#732).
  if (classifyReference(ref) === 'name') {
    const { sources } = await lookupName(ref, setup.resolve);
    if (sources.length === 0)
      throw new ErrBundleNotFound(ref, catalogNames(await catalogOf(setup)));
  }
  const resolved = await resolveBundle(ref, setup.resolve);
  warnAll(resolved.warnings);
  return resolved;
}

async function showVerb(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const resolved = await resolveOffline(args, deps);
  const p = logui.paint(deps.color);
  const text = await definitionText(resolved);
  const description = resolved.body.description;
  const targets = new Set(resolved.contents.packages.map((pkg) => pkg.key)).size;
  logui.print(
    [
      `  ${logui.header(resolved.name, undefined, deps.color)}${description ? `  ${description}` : ''}`,
      `  ${p.muted(sourceLine(resolved.source))}`,
      '',
      // The header already says the description, so the definition skips its line.
      ...text
        .trimEnd()
        .split('\n')
        .filter((line) => description === undefined || !line.startsWith('description:'))
        .map((line) => `    ${line}`),
      '',
      `  resolves to ${p.bold(plural(resolved.contents.packages.length, 'package'))} across ${plural(targets, 'target')}`,
    ].join('\n'),
  );
}

async function exportVerb(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const resolved = await resolveOffline(args, deps);
  process.stdout.write(await definitionText(resolved));
}

// ─── create ──────────────────────────────────────────────────────────────────

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

function rowLabel(row: CaptureRow, plan: CreatePlan): string {
  const pin = capturedPins(plan.pins, [row])[0];
  const marks = [
    ...(row.from === undefined ? [] : [`from ${row.from}`]),
    ...(pin === undefined ? [] : [`${logui.GLYPHS.ceiling} ${pin.version}`]),
    ...(row.untracked ? ['untracked'] : []),
  ];
  return marks.length > 0 ? `${row.name}  ${marks.join('  ')}` : row.name;
}

const EMPTY_CAPTURE =
  'there is nothing to capture. Pass --all to capture what is installed, or run `macup init` to track it first.';

// The filter: one multiselect on a terminal, everything under a pipe (ADR 0061).
async function filterRows(
  plan: CreatePlan,
  name: string,
  deps: CliDeps,
  prompts: BundlePrompts,
): Promise<CaptureRow[] | undefined> {
  if (!prompts.canPrompt()) return [...plan.rows];
  const picked = await prompts.multiselect({
    message: `What goes into ${name}?`,
    color: deps.color,
    options: plan.rows.map((row) => ({
      label: rowLabel(row, plan),
      value: row,
      group: row.key,
    })),
  });
  return isCancel(picked) ? undefined : picked;
}

// ADR 0061's guard, with ADR 0062's inline case: a terminal asks, a pipe
// refuses and names --force, and --force answers in advance.
async function mayWrite(
  target: string,
  name: string,
  setup: ReadSetup,
  args: ParsedArgs,
  deps: CliDeps,
  prompts: BundlePrompts,
): Promise<boolean> {
  const inline = Object.hasOwn(setup.applist.bundleDefinitions, name);
  const what = (await exists(target))
    ? `${target} exists, and create writes the whole file again`
    : inline
      ? `"${name}" is defined inline in ${setup.applistPath}, which shadows the file`
      : undefined;
  if (what === undefined || args.force === true) return true;
  if (!prompts.canPrompt()) throw new MacupError(`${what}. Pass --force to write it anyway.`);
  const answer = await prompts.confirm({
    message: `${what}. Write it anyway?`,
    initialValue: false,
    color: deps.color,
  });
  return answer === true;
}

function summary(plan: CreatePlan, rows: readonly CaptureRow[], color: boolean): string[] {
  const p = logui.paint(color);
  const lines: string[] = [];
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.key, (counts.get(row.key) ?? 0) + 1);
  const keyW = Math.max(0, ...[...counts.keys()].map((k) => k.length)) + 2;
  for (const [key, n] of counts)
    lines.push(`    ${pad(key, keyW)}${p.muted(plural(n, 'package'))}`);
  const pins = capturedPins(plan.pins, rows).length;
  if (pins > 0) lines.push(`    ${pad('pins', keyW)}${p.muted(`${pins} carried`)}`);
  if (plan.omitted.length > 0) {
    lines.push(
      logui.warning(`left out, with no App Store id on this machine: ${plan.omitted.join(', ')}`),
    );
  }
  for (const u of plan.unavailable)
    lines.push(logui.warning(`${u.pluginId} unavailable: ${u.reason}`));
  for (const u of plan.unresolved) lines.push(logui.warning(`${u.ref} left out: ${u.reason}`));
  return lines;
}

// The one line `--description` carries. Given with no text, it is refused
// rather than written as an empty envelope field.
function descriptionOf(args: ParsedArgs): string | undefined {
  const value = args.description;
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ErrUsage('--description needs a line of text, such as --description "Work laptop"');
  }
  return value;
}

async function createVerb(args: ParsedArgs, deps: CliDeps, prompts: BundlePrompts): Promise<void> {
  const name = String(args.name);
  checkBundleName(name);
  const description = descriptionOf(args);
  const setup = await readSetup(deps);
  const target = join(setup.bundlesDir, `${name}.yaml`);
  const plan = await planBundleCreate({
    all: args.all === true,
    applist: setup.applist,
    resolve: (ref) => resolveBundle(ref, setup.resolve),
    plugins: deps.registry,
    ctx: deps.pluginContext,
  });
  if (plan.rows.length === 0) throw new MacupError(EMPTY_CAPTURE);
  const rows = await filterRows(plan, name, deps, prompts);
  if (rows === undefined) {
    logui.print(logui.info('Nothing written.'));
    return;
  }
  if (rows.length === 0) throw new MacupError(EMPTY_CAPTURE);
  const text = documentText(createDocument(plan, rows, description));

  if (args['dry-run'] === true) {
    process.stdout.write(text);
    logui.print(
      [
        '',
        logui.info(
          `[dry-run] would write ${target}${(await exists(target)) ? ', over the file there' : ''}`,
        ),
        ...summary(plan, rows, deps.color),
      ].join('\n'),
    );
    return;
  }
  if (!(await mayWrite(target, name, setup, args, deps, prompts))) {
    logui.print(logui.info('Nothing written.'));
    return;
  }
  await mkdir(dirname(target), { recursive: true });
  await atomicWriteFile(target, text);
  logui.print(
    [
      logui.success(`Wrote ${target}`),
      ...summary(plan, rows, deps.color),
      logui.trace(`Adopt it with \`macup bundle install ${name}\`.`),
    ].join('\n'),
  );
}

// ─── the noun ────────────────────────────────────────────────────────────────

const BUILT: Readonly<Record<BuiltVerb, BundleHandler>> = {
  list: listVerb,
  show: showVerb,
  install: installVerb,
  uninstall: uninstallVerb,
  create: createVerb,
  add: addVerb,
  remove: removeVerb,
  fetch: fetchVerb,
  export: exportVerb,
  update: updateVerb,
  diff: diffVerb,
};

function handlerFor(verb: BundleVerbName): BundleHandler {
  if ((UNBUILT_BUNDLE_VERBS as readonly string[]).includes(verb)) {
    return async () => {
      throw new ErrUsage(`\`macup bundle ${verb}\` is not built yet`);
    };
  }
  return BUILT[verb as BuiltVerb];
}

/**
 * `macup bundle`: one citty subcommand per verb the surface declares, each
 * with the surface's args as they are.
 */
export function buildBundleCommand(
  deps: CliDeps,
  prompts: BundlePrompts = LIVE_PROMPTS,
): CommandDef {
  return defineCommand({
    ...nounCommandDef('bundle'),
    subCommands: Object.fromEntries(
      BUNDLE_VERBS.map((verb) => {
        const run = handlerFor(verb.name);
        return [
          verb.name,
          defineCommand({
            meta: { name: verb.name, description: verb.description },
            args: verb.args,
            run: ({ args }) => run(args as ParsedArgs, deps, prompts),
          }),
        ];
      }),
    ),
  });
}
