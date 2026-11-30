import latencySensitiveRequests from './latency-sensitive-requests/worker.json';
import bulk from './bulk/worker.json';

export interface WorkerDefinition {
  taskQueue: string;
  workflows: Readonly<Record<string, string>>;
  activities: Readonly<Record<string, string>>;
  workflowSlots?: number;
  activitySlots?: number;
  activityRate?: number;
  localReplicas: number;
}

export const workers: Readonly<Record<string, WorkerDefinition>> = {
  'latency-sensitive-requests': latencySensitiveRequests,
  bulk,
};

export function workerDefinition(name: string): WorkerDefinition {
  if (!Object.hasOwn(workers, name)) throw new Error('Unknown worker deployment: ' + name);
  return workers[name];
}
