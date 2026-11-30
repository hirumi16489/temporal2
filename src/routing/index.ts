import { workers } from '../../workers/catalog';
import { defaultRoutes } from './defaults';

export type TaskKind = 'activity' | 'workflow';

export function routesFor(kind: TaskKind, type: string) {
  const defaultWorker = Object.hasOwn(defaultRoutes[kind], type)
    ? defaultRoutes[kind][type]
    : undefined;
  return Object.entries(workers)
    .filter(([, definition]) =>
      Object.hasOwn(kind === 'activity' ? definition.activities : definition.workflows, type),
    )
    .map(([worker, definition]) => ({
      worker,
      taskQueue: definition.taskQueue,
      default: worker === defaultWorker,
    }));
}

export function workflowStartCatalog() {
  const types = new Set(Object.values(workers).flatMap((worker) => Object.keys(worker.workflows)));
  return [...types].sort().map((workflowType) => ({
    workflowType,
    queues: routesFor('workflow', workflowType),
  }));
}

function taskQueueFor(kind: TaskKind, type: string, selection?: string) {
  const routes = routesFor(kind, type);
  const route =
    selection === undefined
      ? routes.find((candidate) => candidate.default)
      : routes.find(
          (candidate) => candidate.worker === selection || candidate.taskQueue === selection,
        );
  if (!route)
    throw new Error(
      `No ${kind} route for ${type}${selection === undefined ? ' by default' : ' via ' + selection}. Eligible workers: ${routes.map((candidate) => candidate.worker).join(', ')}`,
    );
  return route.taskQueue;
}

export const workflowQueue = (type: string, selection?: string) =>
  taskQueueFor('workflow', type, selection);
export const activityQueue = (type: string, selection?: string) =>
  taskQueueFor('activity', type, selection);
