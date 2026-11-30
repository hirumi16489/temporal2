import { temporalConnectionSettings } from '../../../src/platform/connection/index';
import { Client, Connection } from '@temporalio/client';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type {
  ProvisioningRequest,
  MailboxKind,
} from '../../../src/mailbox/application/contracts/index';
import {
  RoomMailboxSetWorkflowType,
  WorkflowTypes,
} from '../../../src/mailbox/application/contracts/index';
import { workflowQueue } from '../../../src/routing/index';
import { setConfigurationPermission } from '../simulator/index';
import { example, configureScenario } from '../fixtures/index';
import { dispatchDemo } from './dispatch';
import { batchedPersonalDemo } from './batched-personal';
import { sharedActivitiesDemo } from './shared-activities';

async function main() {
  const scenario = process.argv[2] ?? 'personal';
  const valid = [
    'personal',
    'room',
    'group',
    'child-workflows',
    'shared-activities',
    'retry',
    'failure',
    'recovery',
    'idempotency',
    'batch',
    'batched-personal',
    'file',
    'isolation',
    'priority',
    'propagation',
  ];
  if (!valid.includes(scenario)) throw new Error('Scenario must be: ' + valid.join(', '));
  const settings = temporalConnectionSettings();
  const connection = await Connection.connect({ address: settings.address, tls: settings.tls });
  try {
    const client = new Client({
      connection,
      namespace: settings.namespace,
    });
    if (scenario === 'isolation' || scenario === 'priority') {
      await dispatchDemo(client, scenario);
      return;
    }
    if (scenario === 'shared-activities') {
      await sharedActivitiesDemo(client, settings.namespace);
      return;
    }
    if (scenario === 'batched-personal') {
      await batchedPersonalDemo(client, settings.namespace);
      return;
    }
    if (scenario === 'child-workflows') {
      const batchId = randomUUID();
      const rooms = ['paris', 'lyon'].map((city) => ({
        ...example('ROOM', batchId + '-' + city),
        displayName: city === 'paris' ? 'Paris meeting room' : 'Lyon meeting room',
        room: { location: city === 'paris' ? 'Paris' : 'Lyon', capacity: 8 },
      }));
      const handle = await client.workflow.start(RoomMailboxSetWorkflowType, {
        args: [{ rooms }],
        taskQueue: workflowQueue(RoomMailboxSetWorkflowType),
        workflowId: 'mailbox-room-set-' + batchId,
      });
      const viewerUrl = (process.env.VIEWER_URL ?? 'http://localhost:7531').replace(/\/$/, '');
      const parentPath = [settings.namespace, handle.workflowId, handle.firstExecutionRunId]
        .map(encodeURIComponent)
        .join('/');
      console.log('Parent graph:', viewerUrl + '/workflow/' + parentPath);
      console.log(
        'Select either child to inspect its run while the parent waits for both results.',
      );
      console.log('Room results:', await handle.result());
      return;
    }
    const count = scenario === 'batch' ? Number(process.argv[3] ?? 10) : 1;
    if (!Number.isInteger(count) || count < 1 || count > 1000)
      throw new Error('Batch size must be 1..1000');
    const handles = await Promise.all(
      Array.from({ length: count }, async () => {
        const kind: MailboxKind =
          scenario === 'room'
            ? 'ROOM'
            : scenario === 'group' || scenario === 'failure'
              ? 'GROUP'
              : 'PERSONAL';
        const input: ProvisioningRequest =
          scenario === 'file'
            ? JSON.parse(readFileSync(process.argv[3], 'utf8'))
            : example(kind, randomUUID());
        const simulation: import('../fixtures/index').MailboxTestScenario = { propagationMs: 0 };
        if (scenario === 'propagation') simulation.propagationMs = 60_000;
        if (scenario === 'retry') simulation.failProvisionAttempts = 2;
        if (scenario === 'failure') simulation.failConfiguration = true;
        if (scenario === 'recovery') {
          setConfigurationPermission(
            process.env.MAILBOX_TEST_PERMISSIONS_FILE ?? '.data/mailbox-permissions.json',
            input.requestId,
            'DENIED',
          );
          Object.assign(simulation, { latencyMs: 1500, propagationMs: 0 });
        }
        if (scenario === 'idempotency') simulation.failAfterConfigurationCommit = true;
        if (scenario === 'batch') simulation.latencyMs = 800;
        await configureScenario(
          process.env.MAILBOX_TEST_BACKEND_URL ?? 'http://127.0.0.1:3001',
          input.requestId,
          simulation,
        );
        const workflowType = WorkflowTypes[input.kind];
        if (!workflowType) throw new Error('Invalid kind');
        const handle = await client.workflow.start(workflowType, {
          args: [input],
          workflowId: 'mailbox-' + input.requestId,
          taskQueue: workflowQueue(workflowType),
        });
        console.log('Started', handle.workflowId);
        const viewer = (process.env.VIEWER_URL ?? 'http://localhost:7531').replace(/\/$/, '');
        const path = [settings.namespace, handle.workflowId, handle.firstExecutionRunId]
          .map(encodeURIComponent)
          .join('/');
        console.log('Browser graph:', viewer + '/workflow/' + path);
        return handle;
      }),
    );
    const results = await Promise.allSettled(handles.map((h) => h.result()));
    for (let i = 0; i < results.length; i++) console.log(handles[i].workflowId, results[i]);
    if (scenario === 'recovery') {
      const handle = handles[0];
      const history = await handle.fetchHistory();
      const permissionFailure = history.events?.some(
        (event) =>
          event.activityTaskFailedEventAttributes?.failure?.applicationFailureInfo?.type ===
          'PermissionDenied',
      );
      if (!permissionFailure)
        throw new Error(
          'Recovery scenario did not reach the expected permission failure; inspect the execution history.',
        );
      const scheduled = history.events?.find(
        (event) =>
          event.activityTaskScheduledEventAttributes?.activityType?.name === 'configureMailbox',
      );
      const resetPoint = history.events
        ?.filter(
          (event) =>
            event.workflowTaskCompletedEventAttributes &&
            Number(event.eventId) < Number(scheduled?.eventId),
        )
        .at(-1);
      if (!resetPoint) throw new Error('No safe configuration reset point found');
      console.log('Expected permission failure. The workflow is closed as FAILED.');
      console.log('Repair dependency: npm run demo -- repair ' + handle.workflowId);
      console.log(
        'Then open the graph viewer: ' + (process.env.VIEWER_URL ?? 'http://localhost:7531'),
      );
      console.log(
        'Select this failed execution → Reset → workflow-task event ' +
          resetPoint?.eventId +
          ' (before configureMailbox).',
      );
      console.log(
        'Reset creates a new run. Only configureMailbox should execute again. Compare both runs in the graph viewer.',
      );
    }
    if (results.some((r) => r.status === 'rejected')) process.exitCode = 1;
  } finally {
    await connection.close();
  }
}
if (require.main === module)
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
