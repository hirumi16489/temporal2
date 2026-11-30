import { createRequire } from 'node:module';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { bundleWorkflowCode } from '@temporalio/worker';
import { bundleFingerprint } from './compiled-dependencies.mjs';

const require = createRequire(import.meta.url);
const { workers, workerDefinition } = require('../build/backend/workers/catalog.js');

export async function buildWorkflowBundles(workerName) {
  const entries =
    workerName === undefined
      ? Object.entries(workers)
      : [[workerName, workerDefinition(workerName)]];
  for (const [name, definition] of entries) {
    const out = resolve('build/backend/workers', name);
    const artifact = resolve(out, 'workflow-bundle.js');
    const stamp = resolve(out, 'workflow-bundle.inputs');
    await rm(stamp, { force: true });
    await rm(artifact, { force: true });
    const registrations = Object.entries(definition.workflows);
    if (!registrations.length) continue;
    const source = registrations.map(([type, module]) => {
      const file = resolve('build/backend/src', module + '.js');
      if (typeof require(file)[type] !== 'function')
        throw new Error(`Workflow ${type} is not exported by ${module}`);
      return `exports[${JSON.stringify(type)}] = require(${JSON.stringify('../../src/' + module + '.js')})[${JSON.stringify(type)}];`;
    });
    await mkdir(out, { recursive: true });
    const entry = resolve(out, 'workflow-exports.cjs');
    await writeFile(entry, source.join('\n') + '\n');
    const bundle = await bundleWorkflowCode({ workflowsPath: entry });
    await writeFile(artifact, bundle.code);
    await writeFile(stamp, bundleFingerprint(name) + '\n');
  }
}
