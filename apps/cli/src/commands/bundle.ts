/**
 * `macup bundle <verb>`: the noun's citty subcommands, built from
 * `BUNDLE_VERBS` in the surface module (ADR 0059), and the verbs that render
 * what the bundle operations return (ADR 0054).
 *
 * `list`, `show` and `export` read offline and probe nothing (ADR 0057,
 * ADR 0082 decision 5). `create` writes one bundle file and never opens the
 * applist for writing (ADR 0061). Each verb in {@link UNBUILT_BUNDLE_VERBS}
 * exits with a usage error until its ticket builds it.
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
import { bodyDocument, documentText, flatDocument } from '../bundles/document';
import { createRemoteSource } from '../bundles/remote';
import {
  type BundleSource,
  type ResolveContext,
  type ResolvedBundle,
  resolveBundle,
} from '../bundles/resolve';
import { BUNDLE_VERBS, type BundleVerbName, TOP_LEVEL_COMMANDS } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { bundleCacheDir, bundlesDir } from '../config/paths';
import { type ApplistRead, ConfigStore, atomicWriteFile } from '../config/store';
import { ErrUsage, MacupError } from '../errors';
import * as logui from '../ui/log';
import { confirm, isCancel, multiselect } from '../ui/prompt';
import { visualWidth } from '../ui/width';

/**
 * The bundle verbs whose handler is not built yet. Each exits with a usage
 * error. A later ticket builds each one and takes it off this list, so the
 * list is empty when the bundle surface is whole.
 */
export const UNBUILT_BUNDLE_VERBS = [
  'install',
  'uninstall',
  'add',
  'remove',
  'fetch',
  'update',
  'diff',
] as const satisfies readonly BundleVerbName[];

/**
 * How `bundle create` asks: whether a person is at the terminal, and the two
 * prompts. The live ones by default; a test passes its own to drive the
 * terminal path without one (TESTING_STRATEGY section 4).
 */
export interface BundlePrompts {
  /** True when stdin and stdout are both a terminal. */
  readonly tty: () => boolean;
  readonly multiselect: typeof multiselect;
  readonly confirm: typeof confirm;
}

const LIVE_PROMPTS: BundlePrompts = {
  tty: () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
  multiselect,
  confirm,
};

type Handler = (args: ParsedArgs, deps: CliDeps, prompts: BundlePrompts) => Promise<void>;
type BuiltVerb = Exclude<BundleVerbName, (typeof UNBUILT_BUNDLE_VERBS)[number]>;

// What the read verbs share: the applist as a read that never writes, and an
// offline resolve context over it.
interface ReadSetup {
  readonly applist: ApplistRead;
  readonly applistPath: string;
  readonly bundlesDir: string;
  readonly cacheDir: string;
  readonly resolve: ResolveContext;
}

async function readSetup(deps: CliDeps): Promise<ReadSetup> {
  const paths = deps.resolvePaths();
  // The strict read refuses a broken or missing named applist, and never
  // migrates or writes (ADR 0058).
  const applist = await new ConfigStore(paths).readStrict();
  const dir = bundlesDir(deps.env, deps.home);
  const cacheDir = bundleCacheDir(deps.env, deps.home);
  return {
    applist,
    applistPath: paths.applistPath,
    bundlesDir: dir,
    cacheDir,
    resolve: {
      definitions: applist.bundleDefinitions,
      applistPath: paths.applistPath,
      bundlesDir: dir,
      home: deps.home,
      cwd: deps.cwd ?? process.cwd(),
      // Offline: only the bundle verbs that act fetch (ADR 0082 decision 5).
      remote: createRemoteSource({
        exec: deps.exec,
        cacheDir,
        signal: deps.signal,
        offline: true,
      }),
    },
  };
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

const pad = (text: string, width: number): string =>
  `${text}${' '.repeat(Math.max(0, width - visualWidth(text)))}`;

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

function warnAll(warnings: readonly string[]): void {
  for (const w of warnings) logui.printErr(logui.warning(w));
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
  readonly extends?: readonly string[];
  readonly description?: string;
  readonly problem?: string;
}

function listRow(entry: CatalogEntry): ListRow {
  const { source, ...rest } = entry;
  return {
    ...rest,
    source: source.kind,
    ...(source.kind === 'inline' ? {} : { path: source.path }),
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
  const extendsOf = (e: CatalogEntry) =>
    e.problem !== undefined ? 'invalid' : e.extends?.length ? e.extends.join(', ') : '-';
  const extendsW = Math.max(7, ...entries.map((e) => extendsOf(e).length)) + 2;
  const lines = [
    `  ${logui.header('bundles', entries.length, color)}`,
    p.muted(
      `    ${pad('bundle', nameW)}${pad('source', sourceW)}${pad('extends', extendsW)}applist`,
    ),
  ];
  for (const [i, e] of entries.entries()) {
    const name = e.shadowed ? p.muted(pad(e.name, nameW)) : pad(e.name, nameW);
    const ext = extendsOf(e);
    const extCell =
      e.problem !== undefined
        ? p.bad(pad(ext, extendsW))
        : ext === '-'
          ? p.muted(pad(ext, extendsW))
          : pad(ext, extendsW);
    const state = e.adopted ? p.good(`${logui.GLYPHS.success} adopted`) : p.muted('-');
    lines.push(`    ${name}${p.muted(pad(sourceLabel(e.source), sourceW))}${extCell}${state}`);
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
    `  ${p.bold(plural(entries.length, 'bundle'))}, ${adopted} adopted, ${shadowed} shadowed`,
  );
  return lines.join('\n');
}

async function listVerb(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const setup = await readSetup(deps);
  const entries = await listBundles({
    definitions: setup.applist.bundleDefinitions,
    applistPath: setup.applistPath,
    adopted: setup.applist.bundles,
    bundlesDir: setup.bundlesDir,
    cacheDir: setup.cacheDir,
  });
  // The shells' lookup: one name per line and nothing else (ADR 0082 decision 9).
  if (args.names === true) {
    for (const name of catalogNames(entries)) process.stdout.write(`${name}\n`);
    return;
  }
  if (args.json === true) {
    console.log(JSON.stringify(entries.map(listRow), null, 2));
    return;
  }
  logui.print(renderCatalog(entries, deps.color));
}

// ─── show and export ─────────────────────────────────────────────────────────

/**
 * The definition as written: a file or a cached remote as its bytes, an
 * inline body serialized as a bundle file (ADR 0082 decision 10).
 */
async function definitionText(resolved: ResolvedBundle): Promise<string> {
  if (resolved.source.kind === 'inline') return documentText(bodyDocument(resolved.body));
  return readFile(resolved.source.path, 'utf8');
}

async function resolveOffline(args: ParsedArgs, deps: CliDeps): Promise<ResolvedBundle> {
  const setup = await readSetup(deps);
  const resolved = await resolveBundle(String(args.name), setup.resolve);
  warnAll(resolved.warnings);
  return resolved;
}

function sourceLine(source: BundleSource): string {
  switch (source.kind) {
    case 'inline':
      return `inline in ${source.applistPath}`;
    case 'cache':
      return `cached from ${source.origin} at ${source.path}`;
    default:
      return `${source.kind} ${source.path}`;
  }
}

async function showVerb(args: ParsedArgs, deps: CliDeps): Promise<void> {
  const resolved = await resolveOffline(args, deps);
  // Standalone and unannotated, so it pipes to a file (ADR 0046).
  if (args.resolved === true) {
    process.stdout.write(documentText(flatDocument(resolved.flat)));
    return;
  }
  const p = logui.paint(deps.color);
  const text = await definitionText(resolved);
  const description = resolved.body.description;
  const targets = new Set(resolved.flat.packages.map((pkg) => pkg.key)).size;
  logui.print(
    [
      `  ${logui.header(resolved.name, undefined, deps.color)}${description ? `  ${description}` : ''}`,
      `  ${p.muted(sourceLine(resolved.source))}`,
      '',
      ...text
        .trimEnd()
        .split('\n')
        .map((line) => `    ${line}`),
      '',
      `  resolves to ${p.bold(plural(resolved.flat.packages.length, 'package'))} across ${plural(targets, 'target')}`,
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
  if (row.kind === 'extends')
    return `extends ${row.name} ${logui.GLYPHS.separator} ${plural(row.count, 'package')}`;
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
  if (!prompts.tty()) return [...plan.rows];
  const picked = await prompts.multiselect({
    message: `What goes into ${name}?`,
    color: deps.color,
    options: plan.rows.map((row) => ({
      label: rowLabel(row, plan),
      value: row,
      group: row.kind === 'extends' ? 'extends' : row.key,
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
  if (!prompts.tty()) throw new MacupError(`${what}. Pass --force to write it anyway.`);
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
  for (const row of rows)
    if (row.kind === 'package') counts.set(row.key, (counts.get(row.key) ?? 0) + 1);
  const keyW = Math.max(0, ...[...counts.keys()].map((k) => k.length)) + 2;
  for (const [key, n] of counts)
    lines.push(`    ${pad(key, keyW)}${p.muted(plural(n, 'package'))}`);
  const parents = rows.filter((r) => r.kind === 'extends').map((r) => r.name);
  if (parents.length > 0) lines.push(`    ${pad('extends', keyW)}${parents.join(', ')}`);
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

const BUILT: Readonly<Record<BuiltVerb, Handler>> = {
  list: listVerb,
  show: showVerb,
  export: exportVerb,
  create: createVerb,
};

function handlerFor(verb: BundleVerbName): Handler {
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
 *
 * @throws Error when `bundle` is missing from `TOP_LEVEL_COMMANDS`, a wiring
 * error that fails at build rather than rendering an empty description.
 */
export function buildBundleCommand(
  deps: CliDeps,
  prompts: BundlePrompts = LIVE_PROMPTS,
): CommandDef {
  const entry = TOP_LEVEL_COMMANDS.find((c) => c.name === 'bundle');
  if (!entry) throw new Error('`bundle` is missing from TOP_LEVEL_COMMANDS');
  return defineCommand({
    meta: { name: entry.name, description: entry.description },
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
