import { resolve } from 'node:path';
import type { NativeConnection } from '@temporalio/worker';
import { createTestMailboxActivities } from '../../demo/src/adapters/index';
import { workerDefinition } from '../../workers/catalog';
import { createWorker } from '../../src/platform/worker-runtime/registration';

export function createTestWorker(connection: NativeConnection, name: string, endpoint: string) {
  const activities = createTestMailboxActivities(endpoint, workerDefinition(name).taskQueue);
  return createWorker(connection, 'default', name, activities, resolve('build/backend/workers'));
}
