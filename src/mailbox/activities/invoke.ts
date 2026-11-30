import { activityInfo, cancellationSignal, log } from '@temporalio/activity';
import type { ExecutionContext } from '../application/index';
import { mapMailboxFailure } from './failure-mapping';

export async function invokeActivity<T>(
  operation: string,
  task: (context: ExecutionContext) => Promise<T> | T,
): Promise<T> {
  const context = { attempt: activityInfo().attempt, signal: cancellationSignal() };
  log.info('Mailbox capability executing', { operation, attempt: context.attempt });
  try {
    return await task(context);
  } catch (error) {
    return mapMailboxFailure(error);
  }
}
