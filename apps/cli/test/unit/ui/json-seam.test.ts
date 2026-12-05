// #436: the print seam places every line. Under the json bit a human line goes
// to stderr and the document alone to stdout (ADR 0086); the dashboard's
// direct write keeps stdout, because the dashboard never runs under --json.

import { afterEach, describe, expect, it } from 'vitest';
import { print, printDirect, printDocument, printErr, setJsonOutput } from '../../../src/ui/log';
import { captureStreams } from '../../fixtures/streams';

// The bit is module state, like the wrap width, so a leaked one would move
// unrelated tests' lines to stderr.
afterEach(() => {
  setJsonOutput(false);
});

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
    const { stdout, stderr } = captureStreams(row.write, { console: true });
    expect({ stdout, stderr }).toEqual({ stdout: row.stdout, stderr: row.stderr });
  });
});
