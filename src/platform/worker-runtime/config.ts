import { workerDefinition } from '../../../workers/catalog';

export function workerConfig(name: string, env: NodeJS.ProcessEnv = process.env) {
  const definition = workerDefinition(name);
  const workflowSlots =
    env.WORKFLOW_TASK_CONCURRENCY === undefined
      ? definition.workflowSlots
      : Number(env.WORKFLOW_TASK_CONCURRENCY);
  const activitySlots =
    env.ACTIVITY_CONCURRENCY === undefined
      ? definition.activitySlots
      : Number(env.ACTIVITY_CONCURRENCY);
  const activityRate =
    env.ACTIVITY_RATE === undefined ? definition.activityRate : Number(env.ACTIVITY_RATE);
  if (
    Object.keys(definition.workflows).length &&
    (!Number.isSafeInteger(workflowSlots) || (workflowSlots ?? 0) < 2)
  )
    throw new Error('Workflow Task slots must be an integer of at least 2 for ' + name);
  if (
    Object.keys(definition.activities).length &&
    (!Number.isSafeInteger(activitySlots) || (activitySlots ?? 0) < 1)
  )
    throw new Error('Activity Task slots must be a positive integer for ' + name);
  if (activityRate !== undefined && (!Number.isFinite(activityRate) || activityRate <= 0))
    throw new Error('Activity rate must be positive for ' + name);
  return { ...definition, workflowSlots, activitySlots, activityRate };
}
