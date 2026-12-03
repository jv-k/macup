// A module resolve hook that appends each bare specifier (a package, not a
// relative path) to the file named by MACUP_IMPORT_LOG, one per line, so a
// test can read which packages a spawned run loaded.
import { appendFileSync } from 'node:fs';

export async function resolve(specifier, context, next) {
  const log = process.env.MACUP_IMPORT_LOG;
  if (
    log &&
    !specifier.startsWith('.') &&
    !specifier.startsWith('/') &&
    !/^[a-z]+:/.test(specifier)
  ) {
    appendFileSync(log, `${specifier}\n`);
  }
  return next(specifier, context);
}
