import { createEnterpriseMailboxPorts } from '../../mailbox/activities/providers/index';
import { bindActivityServices } from '../../mailbox/activities/services';
import { runWorkerHost } from './index';
import { createWorker, registeredActivities } from './registration';

async function main() {
  const name = process.argv[2];
  const activities = registeredActivities(name, bindActivityServices(createEnterpriseMailboxPorts));
  await runWorkerHost(name, (connection, namespace) =>
    createWorker(connection, namespace, name, activities),
  );
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
