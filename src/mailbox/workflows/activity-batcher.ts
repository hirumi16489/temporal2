import {
  ApplicationFailure,
  condition,
  defineSignal,
  getExternalWorkflowHandle,
  isCancellation,
  proxyActivities,
  setHandler,
} from '@temporalio/workflow';
import {
  MailboxBatchSignals,
  type BatchInput,
  type BatchItem,
  type BatchOutcome,
  type BatchResult,
  type MailboxBatchActivities,
  type MailboxBatcherInput,
  type MailboxBatchStage,
  type MailboxBatchSummary,
} from '../application/contracts/index';
import { activityQueue } from '../../routing/index';

function batchActivity<K extends keyof MailboxBatchActivities>(name: K): MailboxBatchActivities[K] {
  return proxyActivities<MailboxBatchActivities>({
    taskQueue: activityQueue(name),
    startToCloseTimeout: '3 minutes',
    scheduleToCloseTimeout: '15 minutes',
    retry: { maximumAttempts: 2 },
  })[name];
}

async function collect<S extends MailboxBatchStage>(
  { stage, maxItems, maxWaitMs }: MailboxBatcherInput,
  execute: (input: BatchInput<S>[]) => Promise<BatchOutcome<BatchResult<S>>[]>,
): Promise<MailboxBatchSummary> {
  const queue: (BatchItem<S> & { queuedAt: number })[] = [];
  const summary: MailboxBatchSummary = { stage, batchSizes: [], failedItems: 0 };
  let draining = false;
  setHandler(defineSignal<[BatchItem<S>]>(MailboxBatchSignals.ENQUEUE), (item) => {
    queue.push({ ...item, queuedAt: Date.now() });
  });
  setHandler(defineSignal(MailboxBatchSignals.DRAIN), () => {
    draining = true;
  });
  while (!draining || queue.length) {
    await condition(() => draining || queue.length > 0);
    if (!queue.length) break;
    const remaining = queue[0].queuedAt + maxWaitMs - Date.now();
    if (!draining && queue.length < maxItems && remaining > 0)
      await condition(() => draining || queue.length >= maxItems, remaining);
    const items = queue.splice(0, maxItems);
    summary.batchSizes.push(items.length);
    let results: BatchOutcome<BatchResult<S>>[];
    try {
      results = await execute(items.map((item) => item.input));
    } catch (error) {
      if (isCancellation(error)) throw error;
      results = items.map(() => ({
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      }));
    }
    await Promise.allSettled(
      items.map(({ replyTo }, index) => {
        const result = results[index] ?? { ok: false, message: 'Batch returned no item result' };
        if (!result.ok) summary.failedItems++;
        return getExternalWorkflowHandle(replyTo.workflowId, replyTo.runId).signal(
          MailboxBatchSignals.RESULT,
          result,
        );
      }),
    );
  }
  return summary;
}

export async function mailboxActivityBatcherWorkflow(input: MailboxBatcherInput) {
  if (
    !Number.isInteger(input?.maxItems) ||
    input.maxItems < 1 ||
    input.maxItems > 50 ||
    !Number.isInteger(input.maxWaitMs) ||
    input.maxWaitMs < 1 ||
    input.maxWaitMs > 30_000
  )
    throw ApplicationFailure.nonRetryable(
      'Use a batch size of 1–50 and wait of 1–30000 ms',
      'InvalidInput',
    );

  switch (input.stage) {
    case 'prepare':
      return collect<'prepare'>(input, batchActivity('prepareMailboxProvisioningBatch'));
    case 'provision':
      return collect<'provision'>(input, batchActivity('provisionMailboxBatch'));
    case 'readiness':
      return collect<'readiness'>(input, batchActivity('checkMailboxReadinessBatch'));
    case 'configure':
      return collect<'configure'>(input, batchActivity('configureMailboxBatch'));
    default:
      throw ApplicationFailure.nonRetryable('Unknown mailbox batch stage', 'InvalidInput');
  }
}
