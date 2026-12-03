// The theme tokens hold each role's colour as an SGR parameter for the command
// line (#248). The dashboard draws with the same tokens, so sgrColor reads
// each form a theme uses into a colour the renderer takes (ADR 0064, Look).

import { describe, expect, it } from 'vitest';
import { sgrColor } from '../../../src/dashboard/colors';

describe('sgrColor', () => {
  it.each([
    { form: '24-bit', params: '38;2;166;226;46', color: { rgb: [166, 226, 46] } },
    { form: '256-colour', params: '38;5;204', color: { index: 204 } },
    { form: 'basic', params: '32', color: { index: 2 } },
    { form: 'bright', params: '97', color: { index: 15 } },
    { form: '24-bit background', params: '48;2;62;61;50', color: { rgb: [62, 61, 50] } },
    { form: '256-colour background', params: '48;5;237', color: { index: 237 } },
    { form: 'basic background', params: '42', color: { index: 2 } },
    { form: 'bright background', params: '100', color: { index: 8 } },
    { form: "the terminal's own", params: '', color: undefined },
  ])('reads the $form form', ({ params, color }) => {
    expect(sgrColor(params)).toEqual(color);
  });
});
