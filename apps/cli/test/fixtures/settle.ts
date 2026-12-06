/**
 * Run `body`, then call `restore` once: straight after a sync return or throw,
 * or once a returned promise settles, so a fixture that stubs around a test
 * body need not know whether the body awaits. The body's value, throw or
 * rejection passes through unchanged.
 */
export function settle<T>(body: () => T, restore: () => void): T {
  let result: T;
  try {
    result = body();
  } catch (error) {
    restore();
    throw error;
  }
  if (result instanceof Promise) return result.finally(restore) as T;
  restore();
  return result;
}
