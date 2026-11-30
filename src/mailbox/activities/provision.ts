import type { MailboxActivities } from '../application/contracts/index';
import type { ActivityServices } from './services';
import { invokeActivity } from './invoke';

export function provisionMailbox(
  bindings: ActivityServices,
): MailboxActivities['provisionMailbox'] {
  const services = bindings.mailbox();
  return (command) =>
    invokeActivity('provisionMailbox', (context) =>
      services.provisioning.provision(command, context),
    );
}
