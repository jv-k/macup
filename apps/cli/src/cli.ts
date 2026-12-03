#!/usr/bin/env node
/**
 * macup — the process adapter (#150).
 *
 * The whole startup path lives in `src/cli/main.ts`, which resolves to an exit
 * code rather than exiting. This file gives it the live process: the real
 * argv, and no overrides, so bootstrap builds the default registry and the
 * execa runner. `main` drains stdout and stderr before it resolves, so the
 * exit cannot cut piped output short.
 *
 * @module
 */

import { main } from './cli/main';

process.exit(await main(process.argv, {}));
