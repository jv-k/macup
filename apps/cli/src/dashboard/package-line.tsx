/**
 * The first line of a detail strip: a package's name in bold, its installed
 * version, the version it can update to, and its state in the state's
 * colour. The backend tabs' strip (`app.tsx`) and the bundles tab's strip
 * for an open bundle (`bundles-view.tsx`) both draw it, so the two cannot
 * drift (#385).
 *
 * @module
 */

import { TextAttributes } from '@opentui/core';
import type { ReactNode } from 'react';
import { GLYPHS } from '../ui/theme';
import { DETAIL_GAP, DETAIL_STATE_GAP, spaces } from './layout';
import type { Palette } from './pill';
import { type Row, STATES, stateText } from './rows';

/** One package's line at the top of a detail strip. */
export function PackageLine({
  row,
  colors,
}: {
  row: Pick<Row, 'name' | 'installed' | 'latest' | 'state'>;
  colors: Palette;
}): ReactNode {
  const [, , role] = STATES[row.state];
  return (
    <text wrapMode="none">
      <span fg={colors.text} attributes={TextAttributes.BOLD}>
        {row.name}
      </span>
      {row.installed === undefined ? null : (
        <span fg={colors.muted}>{`${spaces(DETAIL_GAP)}${row.installed}`}</span>
      )}
      {row.state === 'outdated' && row.latest !== undefined ? (
        <span fg={colors.good}>{` ${GLYPHS.arrow} ${row.latest}`}</span>
      ) : null}
      <span fg={colors[role]}>{`${spaces(DETAIL_STATE_GAP)}${stateText(row.state)}`}</span>
    </text>
  );
}
