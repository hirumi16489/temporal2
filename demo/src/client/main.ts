import { temporalConnectionSettings } from '../../../src/platform/connection/index';
import { readFileSync } from 'node:fs';
import { Client, Connection } from '@temporalio/client';
import { WorkflowTypes, MailboxQueries } from '../../../src/mailbox/application/contracts/index';
import { workflowQueue } from '../../../src/routing/index';
import { createProvisioningPlan } from '../../../src/mailbox/domain/index';
import { toPreparedCommand } from '../../../src/mailbox/application/index';
export async function main(args = process.argv.slice(2)) {
  const [command, value, worker] = args;
  if (!['start', 'status'].includes(command) || !value)
    throw new Error(
      'Usage: npm run demo -- request start <request.json> [worker] | status <workflow-id>',
    );
  const settings = temporalConnectionSettings();
  const connection = await Connection.connect({ address: settings.address, tls: settings.tls });
  try {
    const client = new Client({
      connection,
      namespace: settings.namespace,
    });
    if (command === 'status') {
      console.log(await client.workflow.getHandle(value).query(MailboxQueries.STATUS));
      return;
    }
    const request = toPreparedCommand(
      createProvisioningPlan(JSON.parse(readFileSync(value, 'utf8'))),
    );
    const handle = await client.workflow.start(WorkflowTypes[request.kind], {
      args: [request],
      taskQueue: workflowQueue(WorkflowTypes[request.kind], worker),
      workflowId: 'mailbox-' + request.requestId,
    });
    console.log('Started', handle.workflowId, 'run', handle.firstExecutionRunId);
  } finally {
    await connection.close();
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
