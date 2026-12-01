// PROTOTYPE, throw away. Renders each variant to text with OpenTUI's test
// renderer, after the fake probes finish. Run: bun snap.tsx [width] [height]
import { testRender } from '@opentui/react/test-utils';
import { App } from './index';

const width = Number(process.argv[2] ?? 140);
const height = Number(process.argv[3] ?? 40);
for (const v of [0]) {
  const { renderer, renderOnce, captureCharFrame } = await testRender(<App variant0={v} />, { width, height });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  await new Promise((r) => setTimeout(r, 5200));
  await renderOnce();
  console.log(`===== variant ${'C'[v]} (${width}x${height}) =====`);
  console.log(captureCharFrame());
  renderer.destroy();
}
process.exit(0);
