import type { MailboxActivities } from '../application/contracts/index';
import type { ActivityServices } from './services';
import { invokeActivity } from './invoke';

export function provisionMailboxDistributionGroup(
  bindings: ActivityServices,
): MailboxActivities['provisionMailboxDistributionGroup'] {
  const services = bindings.mailbox();
  return (command) =>
    invokeActivity('provisionMailboxDistributionGroup', (context) =>
      services.distributionGroups.provision(command, context),
    );
}
