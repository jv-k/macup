#!/usr/bin/env node
// The `macup` bin of the npm package (ADR 0065). The package holds no macup
// code: it lists one binary package per architecture as an optional
// dependency, the package manager installs the one whose `os` and `cpu` match,
// and this file runs it with the same arguments and exits with its code.
//
// Plain CommonJS with no dependencies, so it starts on any Node a user has.
// It holds no macup code, so it starts the binary with `child_process`
// directly: the ExecRunner rule in CLAUDE.md governs macup's own calls.
// `scripts/stage-npm.ts` copies it into the published package as bin/macup.cjs.

'use strict';

const { spawn } = require('node:child_process');
const { dirname, join } = require('node:path');

const target = `${process.platform}-${process.arch}`;
const binaryPackage = `macup-${target}`;

function fail(lines) {
  process.stderr.write(`${lines.join('\n')}\n`);
  process.exit(1);
}

if (target !== 'darwin-arm64' && target !== 'darwin-x64') {
  fail([`macup: macup runs on macOS (darwin-arm64 or darwin-x64), and this machine is ${target}.`]);
}

let binary;
try {
  binary = join(dirname(require.resolve(`${binaryPackage}/package.json`)), 'bin', 'macup');
} catch {
  fail([
    `macup: the binary for this machine is missing, because ${binaryPackage} is not installed.`,
    'It is an optional dependency of macup, and this install skipped optional dependencies.',
    'Install macup again with optional dependencies included:',
    '  npm install -g macup --include=optional',
  ]);
}

// The binary reads this to find the package manager that installed it: once
// it runs, its own path no longer shows the one the bin shim named.
const child = spawn(binary, process.argv.slice(2), {
  stdio: 'inherit',
  env: { ...process.env, MACUP_LAUNCHER: process.argv[1] },
});

// The terminal sends Ctrl-C and Ctrl-\ to the binary too, so the launcher
// only waits for it to exit. A signal sent to the launcher alone is passed on.
for (const signal of ['SIGINT', 'SIGQUIT']) process.on(signal, () => {});
for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));

child.on('error', (err) => {
  fail([`macup: could not start ${binary}: ${err.message}`]);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.removeAllListeners(signal);
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
