import type { Client, WorkflowHandleWithFirstExecutionRunId } from '@temporalio/client';
import { randomUUID } from 'node:crypto';
import {
  MailboxBatchSignals,
  MailboxBatchStages,
  MailboxBatchWorkflowTypes,
  type MailboxBatchStage,
  type MailboxBatchSummary,
  type ProvisioningResult,
  type WorkflowRunAddress,
} from '../../../src/mailbox/application/contracts/index';
import { workflowQueue } from '../../../src/routing/index';
import { configureScenario, example } from '../fixtures/index';

export async function batchedPersonalDemo(client: Client, namespace: string) {
  const count = 10;
  const maxWaitMs = 2_000;
  const group = randomUUID();
  const root = (process.env.VIEWER_URL ?? 'http://localhost:7531').replace(/\/$/, '');
  const href = ({ workflowId, runId }: WorkflowRunAddress) =>
    root + '/workflow/' + [namespace, workflowId, runId].map(encodeURIComponent).join('/');
  const address = (handle: { workflowId: string; firstExecutionRunId: string }) => ({
    workflowId: handle.workflowId,
    runId: handle.firstExecutionRunId,
  });
  const backend = process.env.MAILBOX_TEST_BACKEND_URL ?? 'http://127.0.0.1:3001';
  const requests = Array.from({ length: count }, (_, index) =>
    example('PERSONAL', group + '-' + (index + 1)),
  );
  await Promise.all(
    requests.map((request) =>
      configureScenario(backend, request.requestId, {
        latencyMs: 50,
        propagationMs: 0,
      }),
    ),
  );
  const collectors: {
    handle: WorkflowHandleWithFirstExecutionRunId;
    stage: MailboxBatchStage;
  }[] = [];
  let outcomes: PromiseSettledResult<ProvisioningResult>[];
  let summaries: MailboxBatchSummary[];
  try {
    const collector = MailboxBatchWorkflowTypes.COLLECTOR;
    for (const stage of Object.keys(MailboxBatchStages) as MailboxBatchStage[]) {
      const handle = await client.workflow.start(collector, {
        workflowId: 'mailbox-batcher-' + stage + '-' + group,
        taskQueue: workflowQueue(collector),
        args: [{ stage, maxItems: count, maxWaitMs }],
      });
      collectors.push({ stage, handle });
      console.log('Batcher', stage, href(address(handle)));
    }
    const batchers = Object.fromEntries(
      collectors.map(({ stage, handle }) => [stage, address(handle)]),
    );
    const personal = MailboxBatchWorkflowTypes.PERSONAL;
    const parents = requests.map(async (request) => {
      const handle = await client.workflow.start(personal, {
        workflowId: 'mailbox-batched-personal-' + request.requestId,
        taskQueue: workflowQueue(personal),
        args: [{ request, batchers }],
      });
      console.log('Parent', href(address(handle)));
      return (await handle.result()) as ProvisioningResult;
    });
    outcomes = await Promise.allSettled(parents);
  } finally {
    const results = await Promise.allSettled(
      collectors.map(async ({ handle }) => {
        await handle.signal(MailboxBatchSignals.DRAIN);
        return (await handle.result()) as MailboxBatchSummary;
      }),
    );
    summaries = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    for (const result of results) {
      if (result.status === 'rejected') {
        console.error('Batcher could not drain:', result.reason);
        process.exitCode = 1;
      }
    }
  }
  for (const { stage, batchSizes, failedItems } of summaries)
    console.log(
      stage + ':',
      batchSizes.length,
      'batch Activity calls, sizes',
      JSON.stringify(batchSizes),
      'failed items',
      failedItems,
    );
  const calls = summaries.reduce((total, item) => total + item.batchSizes.length, 0);
  const ready = outcomes.filter((outcome) => outcome.status === 'fulfilled').length;
  console.log(`${ready}/${count} mailboxes READY, ${calls} batch Activity calls.`);
  console.log(
    `One Activity call per item per stage would schedule ${count * 4} calls with one check per mailbox.`,
  );
  for (const outcome of outcomes) if (outcome.status === 'rejected') console.error(outcome.reason);
  if (ready !== count) process.exitCode = 1;
}
