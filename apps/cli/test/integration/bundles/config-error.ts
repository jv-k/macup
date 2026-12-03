// An error-path test asserts the MacupError subclass and the exit code
// (docs/CODING_STANDARDS.md, Testing). Shared by the bundle resolver suites.
import { expect } from 'vitest';
import { ErrInvalidConfig } from '../../../src/errors';

/** Assert that `pending` rejects with an ErrInvalidConfig, exit code 1, whose message matches. */
export async function expectConfigError(pending: Promise<unknown>, message: RegExp): Promise<void> {
  const err = await pending.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ErrInvalidConfig);
  expect(err).toMatchObject({ exitCode: 1, message: expect.stringMatching(message) });
}
