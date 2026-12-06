// #521: the settle fixture runs a sync or async body and calls its restore
// once the body settles, passing the outcome through unchanged.

import { describe, expect, it, vi } from 'vitest';
import { settle } from '../../fixtures/settle';

const boom = new Error('boom');

describe('settle', () => {
  it.each([
    { ending: 'a sync return', run: () => 1, pending: false, outcome: { value: 1 } },
    {
      ending: 'a sync throw',
      run: () => {
        throw boom;
      },
      pending: false,
      outcome: { error: boom },
    },
    { ending: 'a resolve', run: async () => 1, pending: true, outcome: { value: 1 } },
    {
      ending: 'a reject',
      run: async () => {
        throw boom;
      },
      pending: true,
      outcome: { error: boom },
    },
  ])(
    'restores once after $ending and passes the outcome through',
    async ({ run, pending, outcome }) => {
      const restore = vi.fn();
      let returned: unknown;
      let thrown: unknown;
      try {
        returned = settle<unknown>(run, restore);
      } catch (error) {
        thrown = error;
      }
      // A promise is still running here, so its restore must wait for it.
      expect(restore).toHaveBeenCalledTimes(pending ? 0 : 1);
      if (pending) {
        expect(returned).toBeInstanceOf(Promise);
        returned = await (returned as Promise<unknown>).catch((error: unknown) => {
          thrown = error;
        });
      }

      expect(restore).toHaveBeenCalledTimes(1);
      expect('error' in outcome ? { error: thrown } : { value: returned }).toEqual(outcome);
    },
  );
});
