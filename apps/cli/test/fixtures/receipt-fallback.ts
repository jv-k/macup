// The machine the appstore plugin's receipt fallback reads (#475): `mas list`
// prints nothing, `find` reports a `_MASReceipt` under /Applications for each
// app, and `plutil` gives each app's Info.plist.

import { APP_STORE_SEARCH_DIRS } from '../../plugins/appstore';
import type { FixtureEntry } from '../../src/exec/fixtures';

/** One App Store app as its bundle's Info.plist describes it. */
export interface ReceiptApp {
  /** The bundle's file name under /Applications, without `.app`. */
  readonly bundle: string;
  readonly CFBundleIdentifier: string;
  readonly CFBundleName: string;
  readonly CFBundleShortVersionString: string;
}

const ok = (stdout: string) => ({ stdout, stderr: '', exitCode: 0 });

/** Fixtures for a machine whose `mas list` is empty and whose receipts list these apps. */
export function receiptFallback(apps: readonly ReceiptApp[]): FixtureEntry[] {
  const receipts = apps.map((a) => `/Applications/${a.bundle}.app/Contents/_MASReceipt\n`).join('');
  return [
    { cmd: 'mas', args: ['list'], result: ok('') },
    ...APP_STORE_SEARCH_DIRS.map((dir) => ({
      cmd: 'find',
      args: [dir, '-maxdepth', '3', '-type', 'd', '-name', '_MASReceipt'],
      result: ok(dir === '/Applications' ? receipts : ''),
    })),
    ...apps.map(({ bundle, ...plist }) => ({
      cmd: 'plutil',
      args: ['-convert', 'json', '-o', '-', `/Applications/${bundle}.app/Contents/Info.plist`],
      result: ok(JSON.stringify(plist)),
    })),
  ];
}

/** Boop, an App Store app that the receipt fallback lists by its bundle identifier. */
export const BOOP: ReceiptApp = {
  bundle: 'Boop',
  CFBundleIdentifier: 'com.okatbest.boop',
  CFBundleName: 'Boop',
  CFBundleShortVersionString: '1.4.0',
};
