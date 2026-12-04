// PROTOTYPE, throw away. Renders each layout and each floating window to text
// with OpenTUI's test renderer. Run: bun snap.tsx [width] [height]
import { testRender } from '@opentui/react/test-utils';
import { App } from './index';
import type { Float } from './parts';

const width = Number(process.argv[2] ?? 120);
const height = Number(process.argv[3] ?? 36);
const scenes: [number, Float, string][] = [
  [0, null, 'A'],
  [1, null, 'B'],
  [2, null, 'C'],
  [0, 'doctor', 'A + doctor'],
  [0, 'system', 'A + system'],
];
for (const [v, f, label] of scenes) {
  const { renderer, renderOnce, captureCharFrame } = await testRender(<App variant0={v} theme0={0} float0={f} />, { width, height });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  await new Promise((r) => setTimeout(r, f === 'doctor' ? 1800 : 300));
  await renderOnce();
  console.log(`===== ${label} (${width}x${height}) =====`);
  console.log(captureCharFrame());
  renderer.destroy();
}
process.exit(0);
