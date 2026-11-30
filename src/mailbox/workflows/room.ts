import type { RoomMailboxRequest, ProvisioningResult } from '../application/contracts/index';
import { mailboxActivity, trackStatus, assertKind, waitForMailbox } from './shared';
const activities = {
  prepareMailboxProvisioning: mailboxActivity('prepareMailboxProvisioning'),
  provisionMailbox: mailboxActivity('provisionMailbox'),
  checkMailboxReadiness: mailboxActivity('checkMailboxReadiness'),
  configureMailbox: mailboxActivity('configureMailbox'),
};
export async function provisionRoomMailboxWorkflow(
  input: RoomMailboxRequest,
): Promise<ProvisioningResult> {
  const status = trackStatus();
  try {
    assertKind(input, 'ROOM');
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
