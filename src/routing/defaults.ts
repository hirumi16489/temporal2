import { MailboxActivityNames, WorkflowTypes } from '../mailbox/application/contracts/index';

export const defaultRoutes: Readonly<
  Record<'workflow' | 'activity', Readonly<Record<string, string>>>
> = {
  workflow: {
    [WorkflowTypes.PERSONAL]: 'latency-sensitive-requests',
    [WorkflowTypes.ROOM]: 'bulk',
    [WorkflowTypes.GROUP]: 'bulk',
  },
  activity: {
    [MailboxActivityNames.PREPARE]: 'bulk',
    [MailboxActivityNames.PROVISION]: 'bulk',
    [MailboxActivityNames.READINESS]: 'bulk',
    [MailboxActivityNames.CONFIGURE]: 'bulk',
    [MailboxActivityNames.GROUP]: 'bulk',
  },
};
