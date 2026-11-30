import { bindActivityServices } from '../../../src/mailbox/activities/services';
import { sleep } from '@temporalio/activity';
import { runWorkerHost } from '../../../src/platform/worker-runtime/index';
import { workerDefinition } from '../../../workers/catalog';
import {
  createWorker,
  registeredActivities,
} from '../../../src/platform/worker-runtime/registration';
import { createMailboxTestPorts } from '../adapters/index';
import { demoPacing, pacedAttempt } from './pacing';

async function main() {
  const pacing = demoPacing();
  console.log('Demo Activity pacing:', JSON.stringify(pacing));
  const name = process.argv[2];
  const { taskQueue } = workerDefinition(name);
  const ports = createMailboxTestPorts(
    process.env.MAILBOX_TEST_BACKEND_URL ?? 'http://127.0.0.1:3001',
    taskQueue,
  );
  const registered = registeredActivities(
    name,
    bindActivityServices(() => ports),
  );
  const activities = Object.fromEntries(
    Object.entries(registered).map(([type, activity]) => [
      type,
      (...args: never[]) => pacedAttempt(async () => activity(...args), pacing, sleep),
    ]),
  );
  await runWorkerHost(name, (connection, namespace) =>
    createWorker(connection, namespace, name, activities),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
