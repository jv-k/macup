import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectShellFromEnv, resolveShellArg } from '../../../src/commands/shell';

describe('detectShellFromEnv', () => {
  it('detects zsh from a typical $SHELL path', () => {
    expect(detectShellFromEnv({ SHELL: '/bin/zsh' })).toBe('zsh');
    expect(detectShellFromEnv({ SHELL: '/usr/local/bin/zsh' })).toBe('zsh');
  });

  it('detects bash from a typical $SHELL path', () => {
    expect(detectShellFromEnv({ SHELL: '/bin/bash' })).toBe('bash');
    expect(detectShellFromEnv({ SHELL: '/usr/bin/bash' })).toBe('bash');
  });

  it('detects fish from a homebrew-installed path', () => {
    expect(detectShellFromEnv({ SHELL: '/opt/homebrew/bin/fish' })).toBe('fish');
  });

  it('is case-insensitive on the basename', () => {
    expect(detectShellFromEnv({ SHELL: '/bin/ZSH' })).toBe('zsh');
  });

  it('returns undefined for shells we do not generate completions for', () => {
    expect(detectShellFromEnv({ SHELL: '/bin/sh' })).toBeUndefined();
    expect(detectShellFromEnv({ SHELL: '/bin/tcsh' })).toBeUndefined();
    expect(detectShellFromEnv({ SHELL: '/usr/local/bin/nu' })).toBeUndefined();
  });

  it('returns undefined when $SHELL is unset or empty', () => {
    expect(detectShellFromEnv({})).toBeUndefined();
    expect(detectShellFromEnv({ SHELL: '' })).toBeUndefined();
  });
});

describe('resolveShellArg', () => {
  afterEach(() => {
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });

  it.each([
    {
      name: 'an explicit shell',
      value: 'fish',
      env: {},
      shell: 'fish',
      stderr: [],
      exitCode: undefined,
    },
    {
      name: 'an empty value with a detectable $SHELL',
      value: '',
      env: { SHELL: '/bin/zsh' },
      shell: 'zsh',
      stderr: ['[detected zsh from $SHELL]'],
      exitCode: undefined,
    },
    {
      name: 'an empty value with no detectable $SHELL',
      value: '',
      env: { SHELL: '/bin/sh' },
      shell: undefined,
      stderr: ['error: could not detect shell from $SHELL. Pass one of: zsh, bash, fish.'],
      exitCode: 1,
    },
    {
      name: 'an unknown shell',
      value: 'tcsh',
      env: { SHELL: '/bin/zsh' },
      shell: undefined,
      stderr: ['error: unknown shell "tcsh". Supported: zsh, bash, fish.'],
      exitCode: 1,
    },
  ])('resolves $name', ({ value, env, shell, stderr, exitCode }) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(resolveShellArg(value, env)).toBe(shell);
    expect(error.mock.calls.map((call) => call.join(' '))).toEqual(stderr);
    expect(process.exitCode).toBe(exitCode);
  });
});
