// Preloaded with `node --import` by the lazy-load regression test. Registers
// hooks.mjs, which records every bare specifier the process resolves.
import { register } from 'node:module';

register('./hooks.mjs', import.meta.url);
