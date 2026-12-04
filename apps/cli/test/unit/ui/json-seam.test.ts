// #436: the print seam places every line. Under the json bit a human line goes
// to stderr and the document alone to stdout (ADR 0086); the dashboard's
// direct write keeps stdout, because the dashboard never runs under --json.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { print, printDirect, printDocument, printErr, setJsonOutput } from '../../../src/ui/log';

// The bit is module state, like the wrap width, so a leaked one would move
// unrelated tests' lines to stderr.
afterEach(() => {
  setJsonOutput(false);
  vi.restoreAllMocks();
});

/** What each stream received during `write`, console and raw writes alike. */
function capture(write: () => void): { stdout: string; stderr: string } {
  const out: string[] = [];
  const err: string[] = [];
  const line = (into: string[]) => (text: unknown) => void into.push(`${String(text)}\n`);
  const raw = (into: string[]) => (chunk: unknown) => {
    into.push(String(chunk));
    return true;
  };
  vi.spyOn(console, 'log').mockImplementation(line(out));
  vi.spyOn(console, 'error').mockImplementation(line(err));
  vi.spyOn(process.stdout, 'write').mockImplementation(raw(out) as typeof process.stdout.write);
  vi.spyOn(process.stderr, 'write').mockImplementation(raw(err) as typeof process.stderr.write);
  write();
  vi.restoreAllMocks();
  return { stdout: out.join(''), stderr: err.join('') };
}

const DOCUMENT = { packages: [{ name: 'jq' }] };
const DOCUMENT_TEXT = `${JSON.stringify(DOCUMENT, null, 2)}\n`;

describe('the json bit at the print seam (#436)', () => {
  it.each([
    { json: false, call: 'print', write: () => print('hi'), stdout: 'hi\n', stderr: '' },
    { json: true, call: 'print', write: () => print('hi'), stdout: '', stderr: 'hi\n' },
    { json: false, call: 'printErr', write: () => printErr('oops'), stdout: '', stderr: 'oops\n' },
    { json: true, call: 'printErr', write: () => printErr('oops'), stdout: '', stderr: 'oops\n' },
    {
      json: true,
      call: 'printDocument',
      write: () => printDocument(DOCUMENT),
      stdout: DOCUMENT_TEXT,
      stderr: '',
    },
    {
      json: false,
      call: 'printDirect',
      write: () => printDirect('frame'),
      stdout: 'frame\n',
      stderr: '',
    },
    {
      json: true,
      call: 'printDirect',
      write: () => printDirect('frame'),
      stdout: 'frame\n',
      stderr: '',
    },
  ])('$call with the json bit $json', (row) => {
    setJsonOutput(row.json);
    expect(capture(row.write)).toEqual({ stdout: row.stdout, stderr: row.stderr });
  });
});
