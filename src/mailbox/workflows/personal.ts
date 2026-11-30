import type { PersonalMailboxRequest, ProvisioningResult } from '../application/contracts/index';
import { mailboxActivity, trackStatus, assertKind, waitForMailbox } from './shared';
const activities = {
  prepareMailboxProvisioning: mailboxActivity(
    'prepareMailboxProvisioning',
    'latency-sensitive-requests',
  ),
  provisionMailbox: mailboxActivity('provisionMailbox', 'latency-sensitive-requests'),
  checkMailboxReadiness: mailboxActivity('checkMailboxReadiness', 'latency-sensitive-requests'),
  configureMailbox: mailboxActivity('configureMailbox', 'latency-sensitive-requests'),
};
export async function provisionPersonalMailboxWorkflow(
  input: PersonalMailboxRequest,
): Promise<ProvisioningResult> {
  const status = trackStatus();
  try {
    assertKind(input, 'PERSONAL');
    const context = await activities.prepareMailboxProvisioning(input);
    status.phase = 'PROVISIONING';
    await activities.provisionMailbox(context);
    status.phase = 'WAITING_FOR_AVAILABILITY';
    await waitForMailbox({ identity: context.identity, requestId: context.requestId }, activities);
    status.phase = 'CONFIGURING';
    await activities.configureMailbox(context);
    status.mailboxConfigured = true;
    status.phase = 'READY';
    return { identity: context.identity, status: 'READY' };
  } catch (error) {
    status.phase = 'FAILED';
    throw error;
  }
}
