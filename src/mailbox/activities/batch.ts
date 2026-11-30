import { cancellationSignal, log } from '@temporalio/activity';
import type { BatchOutcome, MailboxBatchActivities } from '../application/contracts/index';
import type { ActivityServices } from './services';
import { prepareMailboxProvisioning } from './prepare';
import { provisionMailbox } from './provision';
import { checkMailboxReadiness } from './readiness';
import { configureMailbox } from './configure';

function batch<I, O>(operation: string, execute: (input: I) => Promise<O>) {
  return async (inputs: I[]): Promise<BatchOutcome<O>[]> => {
    const signal = cancellationSignal();
    log.info('Mailbox batch executing', { operation, items: inputs.length });
    const results: BatchOutcome<O>[] = [];
    for (const input of inputs) {
      signal.throwIfAborted();
      try {
        results.push({ ok: true, value: await execute(input) });
      } catch (error) {
        signal.throwIfAborted();
        results.push({
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return results;
  };
}

export function prepareMailboxProvisioningBatch(
  services: ActivityServices,
): MailboxBatchActivities['prepareMailboxProvisioningBatch'] {
  return batch('prepareMailboxProvisioningBatch', prepareMailboxProvisioning(services));
}
export function provisionMailboxBatch(
  services: ActivityServices,
): MailboxBatchActivities['provisionMailboxBatch'] {
  return batch('provisionMailboxBatch', provisionMailbox(services));
}
export function checkMailboxReadinessBatch(
  services: ActivityServices,
): MailboxBatchActivities['checkMailboxReadinessBatch'] {
  return batch('checkMailboxReadinessBatch', checkMailboxReadiness(services));
}
export function configureMailboxBatch(
  services: ActivityServices,
): MailboxBatchActivities['configureMailboxBatch'] {
  return batch('configureMailboxBatch', configureMailbox(services));
}
