// #468: zsh's `_macup` runs only inside a completion widget, so this drives the
// shipped script the way TAB does. It installs the script as `_macup` on a
// fresh fpath, starts an interactive zsh in a zpty, types a command line and a
// TAB, and reads what `_macup` offers through a compadd wrapper. The cases are
// the slots past the `'*::'` spec, which narrows `words` to the words after
// `macup`: a dispatch key one word off there offers nothing, and the renderer
// tests, which read the key as text, cannot see it. Adapted from the #438
// probe, itself after zsh-capture-completion.

import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUNDLE_NAME_LOOKUP } from '../../../src/cli/surface';
import { completionScript } from '../../../src/completions';
import { BUILTIN_PLUGINS } from '../../../src/plugins/registry';
import { onPath, stubEnv, stubMacup } from './fixture';

const run = promisify(execFile);

// zsh is on PATH and can load the zpty module the capture needs.
const zshWithZpty = (): boolean => onPath('zsh', ['-fc', 'zmodload zsh/zpty']);

// Sourced by the zsh in the pty. compinit autoloads `_macup` from the fpath
// the way an installed completion is found. The fpath is the fresh dir and
// zsh's own functions alone: the host's site-functions can shadow a helper
// `_macup` calls, and a dangling link there makes compinit print errors. Each
// completion is bracketed by a NUL line before and after, and the shell exits
// after it. The compadd wrapper prints each match instead of adding it, and
// passes through the calls that only collect matches (-O, -A, -D) so `_values`
// and `_describe` still work.
const init = (dir: string): string => `PROMPT=
fpath=(${dir} \${fpath:#*site-functions*})
autoload -U compinit
compinit -u -d ${dir}/zcompdump
bindkey '^I' complete-word
null-line() { print -rn -- $'\\0\\n' }
compprefuncs=(null-line)
comppostfuncs=(null-line exit)
zstyle ':completion:*' list-grouped false
zstyle ':completion:*' insert-tab false
compadd() {
  if [[ \${@[1,(i)(-|--)]} == *-(O|A|D)\\ * ]]; then
    builtin compadd "$@"
    return $?
  fi
  local -a hits
  builtin compadd -A hits "$@"
  (( $#hits )) || return 1
  print -rl -- $IPREFIX\${^hits}
}
print ok
`;

// Run by the outer zsh: start the pty shell, wait for init to report ok, type
// the line and a TAB, and print what lies between the two NUL lines. The wait
// reads until ok or the shell's end, however much the init prints first, and
// a shell that ends without ok fails with what it printed.
const capture = `zmodload zsh/zpty || exit 1
zpty z zsh -f -i
zpty -w z "source \${(q)1}"
local line
local -a got
while zpty -r z line; do
  [[ $line == ok* ]] && break
  got+=($line)
done
[[ $line == ok* ]] || { print -u2 -rl -- 'zsh did not load the init file:' $got; exit 2 }
zpty -w z "$2"$'\\t'
integer seen=0
while zpty -r z; do :; done | while IFS= read -r line; do
  if [[ $line == *$'\\0\\r' ]]; then
    (( seen++ )) && exit 0 || continue
  fi
  (( seen )) && print -r -- $line
done
`;

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'macup-zsh-live-'));
  await writeFile(join(dir, '_macup'), completionScript('zsh', BUILTIN_PLUGINS));
  await writeFile(join(dir, 'init.zsh'), init(dir));
  await writeFile(join(dir, 'capture.zsh'), capture);
  // The bundle name lookup runs `macup` at TAB time: a stub first on PATH
  // prints known names, and only for the lookup's own arguments.
  await stubMacup(
    dir,
    `[ "$*" = "${BUNDLE_NAME_LOOKUP.argv.join(' ')}" ] && printf "base\\nweb\\n"`,
  );
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** What `_macup` offers for `line`, with the cursor at its end. */
async function complete(line: string): Promise<string[]> {
  const { stdout } = await run(
    'zsh',
    ['-f', join(dir, 'capture.zsh'), join(dir, 'init.zsh'), line],
    {
      // FPATH, when the caller exports one, would replace zsh's own fpath.
      env: { ...stubEnv(dir), FPATH: undefined },
      timeout: 20_000,
    },
  );
  return stdout
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter(Boolean);
}

describe.skipIf(!zshWithZpty())("zsh's _macup", () => {
  it.each([
    [
      "a noun's flags past its first slot",
      'macup outdated --json --',
      ['--json', '--changes', '--notify'],
    ],
    [
      "the bundle names and the verb's flags in a verb's first slot",
      'macup bundle show ',
      ['base', 'web', '--resolved'],
    ],
  ])(
    'offers %s',
    async (_, line, offered) => {
      expect(await complete(line)).toEqual(offered);
    },
    30_000,
  );
});
