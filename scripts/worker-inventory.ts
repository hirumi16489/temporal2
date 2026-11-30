import { workers } from '../workers/catalog';
import { workerConfig } from '../src/platform/worker-runtime/config';

const name = process.argv[2];
if (name) {
  console.log(JSON.stringify(workerConfig(name, {}), null, 2));
} else {
  console.table(
    Object.entries(workers).map(([worker, definition]) => ({
      worker,
      queue: definition.taskQueue,
      workflowSlots: definition.workflowSlots ?? 0,
      activitySlots: definition.activitySlots ?? 0,
      workflows: Object.keys(definition.workflows).join(', '),
      activities: Object.keys(definition.activities).join(', '),
      kubernetes: `workers/${worker}/deployment.yaml`,
    })),
  );
}
