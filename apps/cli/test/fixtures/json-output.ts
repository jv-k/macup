// The json bit for a test that builds its deps by hand (#436). Bootstrap sets
// the bit from `--json` at the print seam; a test that skips bootstrap sets it
// here instead, and gets back the value it found, as with `setWrapColumns`.

import { isJsonOutput, setJsonOutput } from '../../src/ui/log';

/** Run `work` as a `--json` run would, with the json bit set, then put the bit back. */
export async function underJson<T>(work: () => Promise<T>): Promise<T> {
  const was = isJsonOutput();
  setJsonOutput(true);
  try {
    return await work();
  } finally {
    setJsonOutput(was);
  }
}
