// PROTOTYPE, throw away. Renders each layout and each window to text with
// OpenTUI's test renderer. Run: bun snap.tsx [width] [height]
import { testRender } from '@opentui/react/test-utils';
import { App } from './index';
import type { Float } from './parts';

const width = Number(process.argv[2] ?? 120);
const height = Number(process.argv[3] ?? 36);
const MARKS = ['brew/git', 'brew/fd', 'npm/eslint'];
const scenes: [
  number,
  Float,
  number,
  string,
  boolean?,
  boolean?,
  string[]?,
  boolean?,
  'uninstall'?,
][] = [
  [3, 'confirm', 0, 'D + uninstall', false, false, MARKS, false, 'uninstall'],
  [3, null, 0, 'D + theme flash', false, false, undefined, true],
  [3, null, 0, 'D + marks', false, false, MARKS],
  [3, 'actions', 0, 'D + actions', false, false, MARKS],
  [3, 'actions', 0, 'D + actions, one row'],
  [3, 'confirm', 0, 'D + confirm'],
  [3, null, 0, 'D + Alt held', false, true],
  [3, null, 0, 'D'],
  [3, null, 0, 'D + Info', true],
  [0, null, 0, 'A'],
  [1, null, 0, 'B'],
  [2, null, 0, 'C'],
  [0, 'update', 60, 'A + update, mid-run'],
  [0, 'update', 400, 'A + update, finished'],
  [0, 'doctor', 400, 'A + doctor'],
  [3, 'help', 0, 'D + help'],
  [3, 'about', 0, 'D + about'],
  [3, 'loading', 0, 'D + loading'],
];
for (const [v, f, ticks, label, info, alt, marks, flash, confirm] of scenes) {
  const { renderer, renderOnce, captureCharFrame } = await testRender(
    <App
      variant0={v}
      theme0={3}
      float0={f}
      ticks0={ticks}
      info0={info}
      alt0={alt}
      marks0={marks}
      flash0={flash}
      confirm0={confirm}
    />,
    { width, height },
  );
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  await new Promise((r) => setTimeout(r, 250));
  await renderOnce();
  console.log(`===== ${label} (${width}x${height}) =====`);
  console.log(captureCharFrame());
  renderer.destroy();
}
process.exit(0);
