import type { MailboxActivities } from '../application/contracts/index';
import type { ActivityServices } from './services';
import { invokeActivity } from './invoke';

export function prepareMailboxProvisioning(
  bindings: ActivityServices,
): MailboxActivities['prepareMailboxProvisioning'] {
  const services = bindings.mailbox();
  return (request) =>
    invokeActivity('prepareMailboxProvisioning', () => services.preparation.prepare(request));
}
