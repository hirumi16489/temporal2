import type { MailboxActivities } from '../activities/mailbox.activities';
import type { PersonalMailboxRequest } from '../requests/mailbox-provisioning.request';

export const MailboxBatchStages = {
  prepare: {
    activity: 'prepareMailboxProvisioningBatch',
    child: 'prepareMailboxInBatchWorkflow',
  },
  provision: {
    activity: 'provisionMailboxBatch',
    child: 'provisionMailboxInBatchWorkflow',
  },
  readiness: {
    activity: 'checkMailboxReadinessBatch',
    child: 'checkMailboxReadinessInBatchWorkflow',
  },
  configure: {
    activity: 'configureMailboxBatch',
    child: 'configureMailboxInBatchWorkflow',
  },
} as const;

export type MailboxBatchStage = keyof typeof MailboxBatchStages;
type BatchableActivities = Pick<
  MailboxActivities,
  'prepareMailboxProvisioning' | 'provisionMailbox' | 'checkMailboxReadiness' | 'configureMailbox'
>;
type StageOperations = {
  prepare: BatchableActivities['prepareMailboxProvisioning'];
  provision: BatchableActivities['provisionMailbox'];
  readiness: BatchableActivities['checkMailboxReadiness'];
  configure: BatchableActivities['configureMailbox'];
};
export type BatchInput<S extends MailboxBatchStage> = Parameters<StageOperations[S]>[0];
export type BatchResult<S extends MailboxBatchStage> = Awaited<ReturnType<StageOperations[S]>>;
export type BatchOutcome<T> = { ok: true; value: T } | { ok: false; message: string };
export type MailboxBatchActivities = {
  [S in MailboxBatchStage as (typeof MailboxBatchStages)[S]['activity']]: (
    inputs: BatchInput<S>[],
  ) => Promise<BatchOutcome<BatchResult<S>>[]>;
};
export interface WorkflowRunAddress {
  workflowId: string;
  runId: string;
}
export interface BatchItem<S extends MailboxBatchStage> {
  input: BatchInput<S>;
  replyTo: WorkflowRunAddress;
}
export interface MailboxBatcherInput {
  stage: MailboxBatchStage;
  maxItems: number;
  maxWaitMs: number;
}
export interface BatchedPersonalMailboxInput {
  request: PersonalMailboxRequest;
  batchers: Record<MailboxBatchStage, WorkflowRunAddress>;
}
export interface MailboxBatchSummary {
  stage: MailboxBatchStage;
  batchSizes: number[];
  failedItems: number;
}
export const MailboxBatchWorkflowTypes = {
  PERSONAL: 'provisionPersonalMailboxBatchedWorkflow',
  COLLECTOR: 'mailboxActivityBatcherWorkflow',
} as const;
export const MailboxBatchSignals = {
  ENQUEUE: 'enqueueMailboxBatchItem',
  RESULT: 'mailboxBatchItemResult',
  DRAIN: 'drainMailboxBatcher',
} as const;
