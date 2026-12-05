import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectShellFromEnv, resolveShellArg } from '../../../src/commands/shell';
import { ErrUsage } from '../../../src/errors';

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
    vi.restoreAllMocks();
  });

  it.each([
    { name: 'an explicit shell', value: 'fish', env: {}, shell: 'fish', stderr: [] },
    {
      name: 'an empty value with a detectable $SHELL',
      value: '',
      env: { SHELL: '/bin/zsh' },
      shell: 'zsh',
      stderr: ['[detected zsh from $SHELL]'],
    },
    {
      name: 'an empty value with no detectable $SHELL',
      value: '',
      env: { SHELL: '/bin/sh' },
      error: 'could not detect shell from $SHELL. Pass one of: zsh, bash, fish.',
      stderr: [],
    },
    {
      name: 'an unknown shell',
      value: 'tcsh',
      env: { SHELL: '/bin/zsh' },
      error: 'unknown shell "tcsh". Supported: zsh, bash, fish.',
      stderr: [],
    },
  ])('resolves $name', ({ value, env, shell, error, stderr }) => {
    const printed = vi.spyOn(console, 'error').mockImplementation(() => {});

    if (error) {
      // An argument error is the boundary's to print, as `error: <message>`.
      const thrown = (() => {
        try {
          resolveShellArg(value, env);
        } catch (err) {
          return err;
        }
      })();
      expect(thrown).toBeInstanceOf(ErrUsage);
      expect(thrown).toMatchObject({ message: error, exitCode: 1 });
    } else {
      expect(resolveShellArg(value, env)).toBe(shell);
    }
    expect(printed.mock.calls.map((call) => call.join(' '))).toEqual(stderr);
  });
});
