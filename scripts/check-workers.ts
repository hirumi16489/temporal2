import { readFileSync, readdirSync } from 'node:fs';
import { MailboxActivityNames, WorkflowTypes } from '../src/mailbox/application/contracts/index';
import { activityQueue, workflowQueue } from '../src/routing/index';
import { defaultRoutes } from '../src/routing/defaults';
import { workers } from '../workers/catalog';
import { workerConfig } from '../src/platform/worker-runtime/config';

const queues = new Set<string>();
for (const [name, worker] of Object.entries(workers)) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error('Invalid deployment name: ' + name);
  if (
    typeof worker.taskQueue !== 'string' ||
    !worker.taskQueue.trim() ||
    queues.has(worker.taskQueue)
  )
    throw new Error('Missing or duplicate task queue for ' + name);
  queues.add(worker.taskQueue);
  if (!Number.isSafeInteger(worker.localReplicas) || worker.localReplicas < 1)
    throw new Error('localReplicas must be a positive integer for ' + name);
  workerConfig(name, {});
  const registrations = [...Object.entries(worker.workflows), ...Object.entries(worker.activities)];
  if (!registrations.length) throw new Error('No registrations for worker ' + name);
  for (const [type, module] of registrations) {
    if (!/^[A-Za-z][A-Za-z0-9_$]*$/.test(type) || !/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(module))
      throw new Error(`Invalid registration ${type}: ${module}`);
  }
  for (const type of Object.keys(worker.workflows)) workflowQueue(type);
  for (const type of Object.keys(worker.activities)) activityQueue(type);
  readFileSync(`workers/${name}/deployment.yaml`);
}
for (const name of readdirSync('workers', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name))
  if (!Object.hasOwn(workers, name)) throw new Error('Add worker to workers/catalog.ts: ' + name);

for (const type of new Set([
  ...Object.values(WorkflowTypes),
  ...Object.keys(defaultRoutes.workflow),
]))
  workflowQueue(type);
for (const type of new Set([
  ...Object.values(MailboxActivityNames),
  ...Object.keys(defaultRoutes.activity),
]))
  activityQueue(type);
