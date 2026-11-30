import { bindActivityServices } from '../../../src/mailbox/activities/services';
import { runWorkerHost } from '../../../src/platform/worker-runtime/index';
import { workerDefinition } from '../../../workers/catalog';
import {
  createWorker,
  registeredActivities,
} from '../../../src/platform/worker-runtime/registration';
import { createMailboxTestPorts } from '../adapters/index';

async function main() {
  const name = process.argv[2];
  const { taskQueue } = workerDefinition(name);
  const ports = createMailboxTestPorts(
    process.env.MAILBOX_TEST_BACKEND_URL ?? 'http://127.0.0.1:3001',
    taskQueue,
  );
  const activities = registeredActivities(
    name,
    bindActivityServices(() => ports),
  );
  await runWorkerHost(name, (connection, namespace) =>
    createWorker(connection, namespace, name, activities),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
