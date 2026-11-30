import { randomUUID } from 'node:crypto';
import type { Client } from '@temporalio/client';
import { WorkflowTypes } from '../../../src/mailbox/application/contracts/index';
import { workflowQueue } from '../../../src/routing/index';
import { configureScenario, example } from '../fixtures/index';

export async function sharedActivitiesDemo(client: Client, namespace: string) {
  const id = randomUUID();
  const backend = process.env.MAILBOX_TEST_BACKEND_URL ?? 'http://127.0.0.1:3001';
  const viewer = (process.env.VIEWER_URL ?? 'http://localhost:7531').replace(/\/$/, '');
  const handles = await Promise.all(
    (['ROOM', 'GROUP'] as const).map(async (kind) => {
      const input = example(kind, 'shared-' + kind.toLowerCase() + '-' + id);
      await configureScenario(backend, input.requestId, { latencyMs: 100, propagationMs: 0 });
      const handle = await client.workflow.start(WorkflowTypes[kind], {
        args: [input],
        workflowId: 'mailbox-' + input.requestId,
        taskQueue: workflowQueue(WorkflowTypes[kind]),
      });
      const path = [namespace, handle.workflowId, handle.firstExecutionRunId]
        .map(encodeURIComponent)
        .join('/');
      console.log(kind + ' tab:', viewer + '/workflow/' + path);
      return handle;
    }),
  );
  console.log('Open both links. These workflows reuse the same bulk Activity implementations.');
  console.log('Each invocation is an independent Activity Task; results are not shared.');
  const results = await Promise.allSettled(handles.map((handle) => handle.result()));
  for (let index = 0; index < results.length; index++)
    console.log(handles[index].workflowId, results[index]);
  if (results.some((result) => result.status === 'rejected')) process.exitCode = 1;
}
