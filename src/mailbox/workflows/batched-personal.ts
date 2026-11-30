import {
  ApplicationFailure,
  condition,
  defineSignal,
  executeChild,
  getExternalWorkflowHandle,
  setHandler,
  uuid4,
  workflowInfo,
} from '@temporalio/workflow';
import {
  MailboxBatchSignals,
  MailboxBatchStages,
  type BatchInput,
  type BatchOutcome,
  type BatchResult,
  type BatchedPersonalMailboxInput,
  type MailboxBatchStage,
  type ProvisioningResult,
  type WorkflowRunAddress,
} from '../application/contracts/index';
import { workflowQueue } from '../../routing/index';
import { assertKind, trackStatus, waitForMailbox } from './shared';

async function waitForBatch<S extends MailboxBatchStage>(
  input: BatchInput<S>,
  batcher: WorkflowRunAddress,
): Promise<BatchResult<S>> {
  if (!batcher?.workflowId || !batcher.runId)
    throw ApplicationFailure.nonRetryable('Supply the shared batcher run address', 'InvalidInput');
  let result: BatchOutcome<BatchResult<S>> | undefined;
  setHandler(
    defineSignal<[BatchOutcome<BatchResult<S>>]>(MailboxBatchSignals.RESULT),
    (outcome) => {
      result ??= outcome;
    },
  );
  const { workflowId, runId } = workflowInfo();
  await getExternalWorkflowHandle(batcher.workflowId, batcher.runId).signal(
    MailboxBatchSignals.ENQUEUE,
    { input, replyTo: { workflowId, runId } },
  );
  if (!(await condition(() => result !== undefined, '2 minutes')) || !result)
    throw ApplicationFailure.nonRetryable('No reply from mailbox batcher', 'BatchReplyTimeout');
  if (!result.ok) throw ApplicationFailure.nonRetryable(result.message, 'MailboxBatchItemFailed');
  return result.value;
}

export function prepareMailboxInBatchWorkflow(
  input: BatchInput<'prepare'>,
  batcher: WorkflowRunAddress,
) {
  return waitForBatch<'prepare'>(input, batcher);
}
export function provisionMailboxInBatchWorkflow(
  input: BatchInput<'provision'>,
  batcher: WorkflowRunAddress,
) {
  return waitForBatch<'provision'>(input, batcher);
}
export function checkMailboxReadinessInBatchWorkflow(
  input: BatchInput<'readiness'>,
  batcher: WorkflowRunAddress,
) {
  return waitForBatch<'readiness'>(input, batcher);
}
export function configureMailboxInBatchWorkflow(
  input: BatchInput<'configure'>,
  batcher: WorkflowRunAddress,
) {
  return waitForBatch<'configure'>(input, batcher);
}

export async function provisionPersonalMailboxBatchedWorkflow(
  input: BatchedPersonalMailboxInput,
): Promise<ProvisioningResult> {
  const status = trackStatus();
  try {
    assertKind(input?.request, 'PERSONAL');
    const { request, batchers } = input;
    if (
      !batchers ||
      Object.keys(MailboxBatchStages).some((stage) => {
        const batcher = batchers[stage as MailboxBatchStage];
        return !batcher?.workflowId || !batcher.runId;
      })
    )
      throw ApplicationFailure.nonRetryable(
        'Supply a running batcher for each stage',
        'InvalidInput',
      );
    const options = (stage: MailboxBatchStage) => ({
      workflowId: 'mailbox-batch-' + stage + '-' + uuid4(),
      taskQueue: workflowQueue(MailboxBatchStages[stage].child),
    });

    const context = await executeChild(prepareMailboxInBatchWorkflow, {
      ...options('prepare'),
      args: [request, batchers.prepare],
    });
    status.phase = 'PROVISIONING';
    await executeChild(provisionMailboxInBatchWorkflow, {
      ...options('provision'),
      args: [context, batchers.provision],
    });
    status.phase = 'WAITING_FOR_AVAILABILITY';
    await waitForMailbox(
      { identity: context.identity, requestId: context.requestId },
      {
        checkMailboxReadiness: (request) =>
          executeChild(checkMailboxReadinessInBatchWorkflow, {
            ...options('readiness'),
            args: [request, batchers.readiness],
          }),
      },
    );
    status.phase = 'CONFIGURING';
    await executeChild(configureMailboxInBatchWorkflow, {
      ...options('configure'),
      args: [context, batchers.configure],
    });
    status.mailboxConfigured = true;
    status.phase = 'READY';
    return { identity: context.identity, status: 'READY' };
  } catch (error) {
    status.phase = 'FAILED';
    throw error;
  }
}
