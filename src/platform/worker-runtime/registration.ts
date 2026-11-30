import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { Worker, type NativeConnection } from '@temporalio/worker';
import type { ActivityServices } from '../../mailbox/activities/services';
import { workerDefinition } from '../../../workers/catalog';
import { workerConfig } from './config';

const loadModule = createRequire(__filename);

type ActivityFactory = (services: ActivityServices) => (...args: never[]) => unknown;

export function activityFactory(name: string, module: string): ActivityFactory {
  if (!/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(module))
    throw new Error('Invalid activity definition path: ' + module);
  const file = resolve(__dirname, '../..', module);
  const factory = (loadModule(file) as Record<string, unknown>)[name];
  if (typeof factory !== 'function')
    throw new Error(`Activity ${name} is not exported by ${module}`);
  return factory as ActivityFactory;
}

export function registeredActivities(name: string, services: ActivityServices) {
  return Object.fromEntries(
    Object.entries(workerDefinition(name).activities).map(([type, module]) => [
      type,
      activityFactory(type, module)(services),
    ]),
  );
}

export async function createWorker(
  connection: NativeConnection,
  namespace: string,
  name: string,
  activities: ReturnType<typeof registeredActivities>,
  bundleDirectory = resolve(__dirname, '../../../workers'),
) {
  const config = workerConfig(name);
  const hasWorkflows = Object.keys(config.workflows).length > 0;
  const hasActivities = Object.keys(activities).length > 0;
  const worker = await Worker.create({
    connection,
    namespace,
    taskQueue: config.taskQueue,
    shutdownGraceTime: '30 seconds',
    shutdownForceTime: '45 seconds',
    ...(hasWorkflows && {
      workflowBundle: { codePath: resolve(bundleDirectory, name, 'workflow-bundle.js') },
      maxConcurrentWorkflowTaskExecutions: config.workflowSlots,
    }),
    ...(hasActivities && {
      activities,
      maxConcurrentActivityTaskExecutions: config.activitySlots,
      maxTaskQueueActivitiesPerSecond: config.activityRate,
    }),
  });
  console.log(
    'Worker ready',
    JSON.stringify({
      worker: name,
      namespace,
      taskQueue: config.taskQueue,
      workflows: Object.keys(config.workflows),
      activities: Object.keys(activities),
      workflowSlots: hasWorkflows ? config.workflowSlots : 0,
      activitySlots: hasActivities ? config.activitySlots : 0,
    }),
  );
  return worker;
}
