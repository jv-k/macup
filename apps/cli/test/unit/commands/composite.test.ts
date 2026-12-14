// The composite `all` is a host surface, not a plugin (issue #140, ADR 0033,
// ADR 0053): COMPOSITE_MANIFEST/COMPOSITE_DECLARATION are what help,
// completions, the docs reference, and `macup plugins` read instead of
// finding an `all` entry in BUILTIN_PLUGINS; listComposite is the host loop
// that replaced the old plugin's own list() method. The install/update run
// itself (skip/pin, skip.all, failure isolation) is covered at the Install
// run / Update run (test/integration/plugins/run.test.ts), and its rendering
// through the citty subcommand tree in composite-mutate.test.ts. This file
// covers the declaration, the list fan-out, and the citty wiring of `all list`.

import { runCommand } from 'citty';
import type { CommandDef, SubCommandsDef } from 'citty';
import { describe, expect, it, vi } from 'vitest';
import {
  COMPOSITE_DECLARATION,
  COMPOSITE_MANIFEST,
  buildCompositeCommand,
  listComposite,
  withComposite,
} from '../../../src/commands/composite';
import type { CommandDeps } from '../../../src/commands/from-manifest';
import { ErrUsage } from '../../../src/errors';
import { FixtureExecRunner } from '../../../src/exec/fixtures';
import type { ListOptions, PackageStatus, Plugin, PluginContext } from '../../../src/plugins/types';
import { underJson } from '../../fixtures/json-output';

function makeCtx(): PluginContext {
  return {
    exec: {
      run: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      onPath: () => true,
    },
    log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    signal: new AbortController().signal,
  };
}

function fakePlugin(
  id: string,
  list: (ctx: PluginContext, opts: ListOptions) => Promise<PackageStatus[]>,
): Plugin {
  return {
    manifest: {
      id,
      displayName: id,
      supportedOS: ['darwin'],
      requires: [],
      configKeys: [],
      capabilities: {
        list: true,
        install: true,
        update: true,
        track: false,
        untrack: false,
        outdated: true,
      },
    },
    check: async () => {},
    list,
  };
}

describe('COMPOSITE_MANIFEST', () => {
  it('declares id "all" with list true and track/untrack false', () => {
    expect(COMPOSITE_MANIFEST.id).toBe('all');
    expect(COMPOSITE_MANIFEST.capabilities.list).toBe(true);
    expect(COMPOSITE_MANIFEST.capabilities.install).toBe(true);
    expect(COMPOSITE_MANIFEST.capabilities.update).toBe(true);
    expect(COMPOSITE_MANIFEST.capabilities.track).toBe(false);
    expect(COMPOSITE_MANIFEST.capabilities.untrack).toBe(false);
    expect(COMPOSITE_MANIFEST.configKeys).toEqual([]);
    expect(COMPOSITE_MANIFEST.requires).toEqual([]);
  });
});

describe('COMPOSITE_DECLARATION', () => {
  it('exposes the manifest for read-only surfaces (help/completions/docs/plugins report)', () => {
    expect(COMPOSITE_DECLARATION.manifest).toBe(COMPOSITE_MANIFEST);
  });
});

describe('withComposite', () => {
  it('appends COMPOSITE_DECLARATION after the given plugins, in order', () => {
    const a = fakePlugin('a', async () => []);
    const b = fakePlugin('b', async () => []);
    expect(withComposite([a, b])).toEqual([a, b, COMPOSITE_DECLARATION]);
  });

  it('appends the declaration even for an empty list', () => {
    expect(withComposite([])).toEqual([COMPOSITE_DECLARATION]);
  });
});

describe('listComposite', () => {
  it('concatenates list() results from every constituent', async () => {
    const p1 = fakePlugin('a', async () => [
      { ref: { kind: 'a', name: 'x' }, installed: true, updateStatus: 'current' },
    ]);
    const p2 = fakePlugin('b', async () => [
      { ref: { kind: 'b', name: 'y' }, installed: true, updateStatus: 'current' },
    ]);
    const { statuses } = await listComposite([p1, p2], makeCtx(), {});
    expect(statuses.map((s) => s.ref.name).sort()).toEqual(['x', 'y']);
  });

  it('isolates a failing constituent — the others still report, and a warning names the failure', async () => {
    const good = fakePlugin('good', async () => [
      { ref: { kind: 'g', name: 'ok' }, installed: true, updateStatus: 'current' },
    ]);
    const bad = fakePlugin('bad', async () => {
      throw new Error('mas not authenticated');
    });
    const warns: string[] = [];
    const ctx: PluginContext = {
      ...makeCtx(),
      log: { ...makeCtx().log, warn: (m) => warns.push(m) },
    };
    const { statuses } = await listComposite([good, bad], ctx, {});
    expect(statuses).toHaveLength(1);
    expect(statuses[0]?.ref.name).toBe('ok');
    expect(warns.some((w) => w.includes('bad'))).toBe(true);
  });

  it('threads listOptions (onlyOutdated) through to every constituent', async () => {
    const seen: (boolean | undefined)[] = [];
    const p = fakePlugin('a', async (_ctx, opts) => {
      seen.push(opts.onlyOutdated);
      return [];
    });
    await listComposite([p], makeCtx(), { onlyOutdated: true });
    expect(seen).toEqual([true]);
  });
});

describe('buildCompositeCommand — list', () => {
  it('prints packages fanned out across constituents', async () => {
    const p1 = fakePlugin('brew', async () => [
      { ref: { kind: 'formula', name: 'jq' }, installed: true, updateStatus: 'current' },
    ]);
    const deps: CommandDeps = {
      exec: new FixtureExecRunner({ fixtures: [], onPath: [] }),
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      getStore: async () => ({}) as never,
      suppressBar: true,
      signal: new AbortController().signal,
    };
    const cmd = buildCompositeCommand([p1], deps);
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m?: unknown) => {
      logs.push(String(m));
    });
    try {
      const subCmds = cmd.subCommands as SubCommandsDef;
      await underJson(() => runCommand(subCmds.list as CommandDef, { rawArgs: ['--json'] }));
    } finally {
      spy.mockRestore();
    }
    const payload = JSON.parse(logs.join(''));
    expect(payload).toEqual([
      { ref: { kind: 'formula', name: 'jq' }, installed: true, updateStatus: 'current' },
    ]);
  });

  it('reports a query failure via the JSON error field, same as a real plugin list', async () => {
    const bad = fakePlugin('mas', async () => {
      throw new Error('mas not authenticated');
    });
    const deps: CommandDeps = {
      exec: new FixtureExecRunner({ fixtures: [], onPath: [] }),
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      getStore: async () => ({}) as never,
      suppressBar: true,
      signal: new AbortController().signal,
    };
    const cmd = buildCompositeCommand([bad], deps);
    const logs: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((m?: unknown) => {
      logs.push(String(m));
    });
    try {
      const subCmds = cmd.subCommands as SubCommandsDef;
      await underJson(() => runCommand(subCmds.list as CommandDef, { rawArgs: ['--json'] }));
    } finally {
      spy.mockRestore();
    }
    const payload = JSON.parse(logs.join(''));
    expect(payload.error).toContain('mas');
    expect(payload.packages).toEqual([]);
  });
});

// #732: `all update jq` updated every outdated package and dropped `jq` in
// silence. The surface no longer declares names, and the command refuses one
// before any plugin runs.
describe('buildCompositeCommand: package names', () => {
  it.each(['install', 'update'])('refuses a package name given to all %s', async (verb) => {
    const list = vi.fn(async () => []);
    const deps: CommandDeps = {
      exec: new FixtureExecRunner({ fixtures: [], onPath: [] }),
      log: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
      getStore: async () => ({}) as never,
      suppressBar: true,
      signal: new AbortController().signal,
    };
    const subCmds = buildCompositeCommand([fakePlugin('brew', list)], deps)
      .subCommands as SubCommandsDef;
    const err = await runCommand(subCmds[verb] as CommandDef, { rawArgs: ['jq', '--dry-run'] })
      .then(() => undefined)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ErrUsage);
    expect((err as ErrUsage).exitCode).toBe(1);
    expect((err as ErrUsage).message).toBe(
      `\`macup all ${verb}\` runs every plugin, so it takes no package names. To ${verb} jq, name its plugin: \`macup <plugin> ${verb} jq\`.`,
    );
    expect(list).not.toHaveBeenCalled();
  });
});
