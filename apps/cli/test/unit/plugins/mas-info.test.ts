import { describe, expect, it } from 'vitest';
import { parseMasInfoName } from '../../../plugins/mas';

describe('parseMasInfoName', () => {
  // mas 7 prints one field a line. Earlier mas heads the page with the name,
  // version and price. Track by id reads the name from either.
  it.each([
    ['mas 7', 'App ▁▁▁▁▁▁▁▁ Things 3\nVersion ▁▁▁▁ 3.25\nPrice ▁▁▁▁▁▁ £49.99\n', 'Things 3'],
    ['mas 6', 'Keynote 14.2 [Free]\nBy: Apple\n', 'Keynote'],
    ['neither', 'No app found\n', undefined],
  ])('reads the name from %s output', (_, stdout, name) => {
    expect(parseMasInfoName(stdout)).toBe(name);
  });
});
