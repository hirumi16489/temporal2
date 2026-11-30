import {
  MailboxActivityNames,
  MailboxBatchStages,
  MailboxBatchWorkflowTypes,
  RoomMailboxSetWorkflowType,
  WorkflowTypes,
} from '../mailbox/application/contracts/index';

export const defaultRoutes: Readonly<
  Record<'workflow' | 'activity', Readonly<Record<string, string>>>
> = {
  workflow: {
    [WorkflowTypes.PERSONAL]: 'latency-sensitive-requests',
    [WorkflowTypes.ROOM]: 'bulk',
    [RoomMailboxSetWorkflowType]: 'bulk',
    [MailboxBatchWorkflowTypes.PERSONAL]: 'bulk',
    [MailboxBatchWorkflowTypes.COLLECTOR]: 'bulk',
    ...Object.fromEntries(Object.values(MailboxBatchStages).map(({ child }) => [child, 'bulk'])),
    [WorkflowTypes.GROUP]: 'bulk',
  },
  activity: {
    [MailboxActivityNames.PREPARE]: 'bulk',
    [MailboxActivityNames.PROVISION]: 'bulk',
    [MailboxActivityNames.READINESS]: 'bulk',
    [MailboxActivityNames.CONFIGURE]: 'bulk',
    [MailboxActivityNames.GROUP]: 'bulk',
    ...Object.fromEntries(
      Object.values(MailboxBatchStages).map(({ activity }) => [activity, 'bulk']),
    ),
  },
};
