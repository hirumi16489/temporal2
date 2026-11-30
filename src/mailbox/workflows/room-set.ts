import { ApplicationFailure, executeChild, uuid4 } from '@temporalio/workflow';
import { WorkflowTypes, type RoomMailboxSetRequest } from '../application/contracts/index';
import { workflowQueue } from '../../routing/index';
import { provisionRoomMailboxWorkflow } from './room';

export async function provisionRoomMailboxSetWorkflow(input: RoomMailboxSetRequest) {
  if (
    !Array.isArray(input?.rooms) ||
    !input.rooms.length ||
    input.rooms.some((room) => room?.kind !== 'ROOM')
  ) {
    throw ApplicationFailure.nonRetryable(
      'Provide at least one room mailbox request',
      'InvalidInput',
    );
  }
  return Promise.all(
    input.rooms.map((room) =>
      executeChild(provisionRoomMailboxWorkflow, {
        workflowId: 'mailbox-room-' + uuid4(),
        taskQueue: workflowQueue(WorkflowTypes.ROOM),
        args: [room],
      }),
    ),
  );
}
