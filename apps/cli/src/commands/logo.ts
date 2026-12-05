/**
 * `macup logo [scale]`: print the Apple logo at an optional scale.
 *
 * The scale is a number in the half-open range (0, 1], and an omitted one
 * draws at 1. Invalid input writes an error and sets exit code 1: citty
 * parses the positional as a string, and does not check the range.
 *
 * @module
 */

import { defineCommand } from 'citty';
import { nounCommandDef } from '../cli/surface';
import type { CliDeps, ParsedArgs } from '../cli/types';
import { renderAppleLogo } from '../ui/logo';

/** `macup logo`: print the logo, optionally scaled. */
export async function runLogo(args: ParsedArgs, deps: CliDeps): Promise<void> {
  let scale = 1;
  const value = args.scale;
  if (value !== undefined && value !== '') {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1) {
      console.error(`error: invalid logo scale "${value}" (expected a number in (0, 1]).`);
      process.exitCode = 1;
      return;
    }
    scale = parsed;
  }
  console.log(renderAppleLogo({ color: deps.color, scale }));
}

/** `macup logo [scale]`. */
export function buildLogoCommand(deps: CliDeps) {
  return defineCommand({
    ...nounCommandDef('logo'),
    run: ({ args }) => runLogo(args, deps),
  });
}
