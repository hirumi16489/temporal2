import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { rmSync } from 'node:fs';

const require = createRequire(import.meta.url);
const tsc = require.resolve('typescript/bin/tsc');
function run(args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
const [action, workerName] = process.argv.slice(2);
if (action === 'clean') {
  rmSync('build', { force: true, recursive: true });
} else if (['build', 'build-production', 'typecheck'].includes(action)) {
  const includeDemo = action !== 'build-production' && !workerName;
  run(['--import', 'tsx', 'scripts/check-workers.ts']);
  run([
    tsc,
    '-p',
    includeDemo ? 'tsconfig.demo.json' : 'tsconfig.json',
    ...(action === 'typecheck' ? ['--noEmit'] : []),
  ]);
  if (includeDemo) {
    run([tsc, '-p', 'tsconfig.tools.json']);
    run([tsc, '-p', 'test/tsconfig.ui.json']);
  }
  if (!workerName) run([tsc, '-p', 'viewer/tsconfig.json']);
  if (action !== 'typecheck') {
    const { workers, workerDefinition } = require('../build/backend/workers/catalog.js');
    const {
      activityFactory,
    } = require('../build/backend/src/platform/worker-runtime/registration.js');
    const selected =
      workerName === undefined ? Object.values(workers) : [workerDefinition(workerName)];
    for (const definition of selected) {
      for (const [name, module] of Object.entries(definition.activities))
        activityFactory(name, module);
    }
    const { buildWorkflowBundles } = await import('./bundle-workflows.mjs');
    await buildWorkflowBundles(workerName);
    if (!workerName)
      run([join(dirname(require.resolve('vite/package.json')), 'bin/vite.js'), 'build', 'viewer']);
  }
} else {
  throw new Error('Unknown build task: ' + action);
}
