// Run a sync or async body and undo its setup once the body settles, for a
// fixture that stubs something around a test body that may or may not await.

/**
 * Run `body`, then call `restore` once: straight after a sync return or throw,
 * or once a returned promise settles. The body's value, throw or rejection
 * passes through unchanged.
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
