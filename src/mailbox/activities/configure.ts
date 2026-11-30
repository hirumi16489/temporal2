import type { MailboxActivities } from '../application/contracts/index';
import type { ActivityServices } from './services';
import { invokeActivity } from './invoke';

export function configureMailbox(
  bindings: ActivityServices,
): MailboxActivities['configureMailbox'] {
  const services = bindings.mailbox();
  return (command) =>
    invokeActivity('configureMailbox', (context) =>
      services.configuration.configure(command, context),
    );
}
