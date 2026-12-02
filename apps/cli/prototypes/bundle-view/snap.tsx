// PROTOTYPE, throw away. Renders each variant to text with OpenTUI's test
// renderer. Run: bun snap.tsx [width] [height] [install|uninstall]
import { testRender } from '@opentui/react/test-utils';
import { App } from './index';

const width = Number(process.argv[2] ?? 140);
const height = Number(process.argv[3] ?? 36);
const plan = process.argv[4] as 'install' | 'uninstall' | undefined;
for (const v of plan ? [0] : [0, 1, 2]) {
  const { renderer, renderOnce, captureCharFrame } = await testRender(<App variant0={v} plan0={plan} />, { width, height });
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  await new Promise((r) => setTimeout(r, 300));
  await renderOnce();
  console.log(`===== ${plan ? `preview: ${plan}` : `variant ${'ABC'[v]}`} (${width}x${height}) =====`);
  console.log(captureCharFrame());
  renderer.destroy();
}
process.exit(0);
