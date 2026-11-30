import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { watch } from 'chokidar';
import { createRequire } from 'node:module';
import { sep as pathSeparator } from 'node:path';
import { simulatedWorkerEntry, simulatorEntry } from '../demo/entrypoints.mjs';
import {
  securityDemoOptions,
  spawnSecureTemporal,
  spawnTemporal,
  waitForTemporal,
} from './temporal.mjs';
if (existsSync('.env')) process.loadEnvFile('.env');
const secure = process.argv.includes('--security');
const external = process.argv.includes('--external-temporal');
// Managed local development exposes its own Temporal instance. External/shared viewers opt in.
if (
  !external &&
  !secure &&
  ['127.0.0.1', 'localhost'].includes(process.env.VIEWER_HOST ?? '127.0.0.1')
)
  process.env.VIEWER_ENABLE_WRITE_ACTIONS ??= 'true';
const watching = !process.argv.includes('--no-watch');
const require = createRequire(import.meta.url);
let temporal,
  children = [],
  closing = false,
  restarting = false,
  pending = false,
  timer;
function start(name, args) {
  const child = spawn(process.execPath, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WORKER_HEALTH_PORT: undefined },
  });
  for (const stream of [child.stdout, child.stderr])
    createInterface({ input: stream }).on('line', (line) => console.log(`[${name}] ${line}`));
  child.on('error', (error) => console.error(`[${name}]`, error));
  child.once('exit', (code) => {
    if (!restarting && !closing) {
      console.error(`${name} exited (${code}); stopping the stack.`);
      process.exitCode = code || 1;
      void stopAll()
        .then(stopTemporal)
        .then(() => process.exit());
    }
  });
  children.push(child);
  return child;
}
async function command(args) {
  const child = spawn(process.execPath, args, { stdio: 'inherit' });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error('Command failed: ' + args.join(' '))),
    );
  });
}
async function stopAll() {
  const stopped = children.map(
    (child) =>
      new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        child.once('exit', resolve);
        child.kill('SIGTERM');
        const timeout = setTimeout(() => child.kill('SIGKILL'), 50_000);
        timeout.unref();
        child.once('exit', () => clearTimeout(timeout));
      }),
  );
  children = [];
  await Promise.all(stopped);
}
function startAll() {
  for (const id of Object.keys(require.cache)) {
    if (
      id.includes('build' + pathSeparator + 'backend' + pathSeparator + 'workers' + pathSeparator)
    )
      delete require.cache[id];
  }
  const { workers } = require('../build/backend/workers/catalog.js');
  start('viewer', ['viewer/server.mjs']);
  start('simulator', [simulatorEntry]);
  for (const [worker, definition] of Object.entries(workers)) {
    for (let replica = 0; replica < definition.localReplicas; replica++)
      start(worker + ':' + (replica + 1), [simulatedWorkerEntry, worker]);
  }
}
async function rebuild() {
  if (restarting) {
    pending = true;
    return;
  }
  restarting = true;
  try {
    await stopAll();
    await command(['scripts/tasks.mjs', 'build']);
    if (!closing) startAll();
  } catch (error) {
    console.error(error.message, watching ? 'Fix the error and save to retry.' : '');
    if (!watching) {
      closing = true;
      process.exitCode = 1;
      await stopAll();
      await stopTemporal();
    }
  } finally {
    restarting = false;
    if (pending && !closing) {
      pending = false;
      void rebuild();
    }
  }
}
let watcher;
if (watching) {
  const paths = [
    'src',
    'workers',
    'demo/src',
    'viewer/src',
    'viewer/index.html',
    'viewer/server.mjs',
    'viewer/server-lib.mjs',
    'viewer/history.mjs',
    'viewer/vite.config.ts',
    'viewer/tailwind.config.js',
  ];
  watcher = watch(paths, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
  });
  watcher.on('all', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void rebuild(), 300);
  });
}
for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    closing = true;
    clearTimeout(timer);
    await watcher?.close();
    await stopAll();
    await stopTemporal();
    process.exit(0);
  });
async function stopTemporal() {
  if (!temporal || temporal.exitCode !== null || temporal.signalCode !== null) return;
  const child = temporal;
  await new Promise((done) => {
    child.once('exit', done);
    child.kill('SIGTERM');
    const timeout = setTimeout(() => child.kill('SIGKILL'), 12_000);
    timeout.unref();
    child.once('exit', () => clearTimeout(timeout));
  });
}
try {
  if (!external) {
    const options = secure ? securityDemoOptions() : undefined;
    if (options) Object.assign(process.env, options.children);
    temporal = options ? spawnSecureTemporal(options) : spawnTemporal();
    for (const stream of [temporal.stdout, temporal.stderr])
      createInterface({ input: stream }).on('line', (line) => console.log(`[temporal] ${line}`));
    temporal.once('exit', () => {
      if (!closing) {
        closing = true;
        process.exitCode = 1;
        clearTimeout(timer);
        console.error('Temporal exited; stopping the stack.');
        void watcher?.close();
        void stopAll();
      }
    });
    await waitForTemporal(
      temporal,
      process.env.TEMPORAL_ADDRESS ?? 'localhost:7233',
      () => closing,
      options?.tls,
    );
    console.log(
      secure ? 'Native mTLS Temporal server ready at ' + options.address : 'Temporal server ready',
    );
  }
  if (!closing) await rebuild();
} catch (error) {
  closing = true;
  process.exitCode = 1;
  console.error(error.message);
  await watcher?.close();
  await stopAll();
  await stopTemporal();
}
