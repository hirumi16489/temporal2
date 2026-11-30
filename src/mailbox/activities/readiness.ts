import type { MailboxActivities } from '../application/contracts/index';
import type { ActivityServices } from './services';
import { invokeActivity } from './invoke';

export function checkMailboxReadiness(
  bindings: ActivityServices,
): MailboxActivities['checkMailboxReadiness'] {
  const services = bindings.mailbox();
  return (request) =>
    invokeActivity('checkMailboxReadiness', (context) =>
      services.readiness.check(request, context),
    );
}
