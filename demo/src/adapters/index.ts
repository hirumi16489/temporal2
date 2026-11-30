import { bindActivityServices } from '../../../src/mailbox/activities/services';
import { type MailboxPorts, type OperationContext } from '../../../src/mailbox/application/index';
import { registeredActivities } from '../../../src/platform/worker-runtime/registration';
import { workers } from '../../../workers/catalog';
import { provisioningHoldMs } from '../fixtures/index';
import {
  DependencyUnavailable,
  PermissionDenied,
  IdentityConflict,
  InvalidMailboxRequest,
} from '../../../src/mailbox/domain/index';
export function createMailboxTestPorts(url: string, pool = 'unassigned'): MailboxPorts {
  async function call(path: string, context: OperationContext, input?: unknown): Promise<any> {
    let response: Response;
    const timeout = AbortSignal.timeout(path === '/mailboxes' ? provisioningHoldMs + 500 : 10_000);
    try {
      response = await fetch(url + path, {
        method: input === undefined ? 'GET' : 'POST',
        headers: {
          'content-type': 'application/json',
          'x-activity-pool': pool,
          'idempotency-key': context.idempotencyKey,
        },
        body: input === undefined ? undefined : JSON.stringify({ input, attempt: context.attempt }),
        signal: context.signal ? AbortSignal.any([context.signal, timeout]) : timeout,
      });
    } catch (error) {
      if (context.signal?.aborted) throw error;
      throw new DependencyUnavailable('Mailbox test backend unavailable', { cause: error });
    }
    const data = (await response.json()) as any;
    if (!response.ok) {
      if (response.status === 403 || response.status === 401)
        throw new PermissionDenied(data.error);
      if (response.status === 409) throw new IdentityConflict(data.error);
      if (response.status >= 400 && response.status < 500 && response.status !== 429)
        throw new InvalidMailboxRequest(data.error);
      throw new DependencyUnavailable(data.error ?? 'Test dependency failed');
    }
    return data;
  }
  return {
    mailboxes: {
      ensureMailbox: async (plan, context) => (await call('/mailboxes', context, plan)).status,
      isReady: async (identity, _requestId, context) =>
        (await call('/mailboxes/' + encodeURIComponent(identity), context)).available,
      configureSettings: async (plan, context) => {
        await call('/configure', context, plan);
      },
    },
    directory: {
      configureOwner: async (plan, context) => {
        await call('/owners', context, plan);
      },
    },
    groups: {
      ensureDistributionGroup: async (plan, context) => {
        await call('/groups', context, plan);
      },
    },
  };
}
export function createTestMailboxActivities(url: string, taskQueue: string) {
  const name = Object.keys(workers).find((worker) => workers[worker].taskQueue === taskQueue);
  if (!name) throw new Error('No worker registered for queue ' + taskQueue);
  return registeredActivities(
    name,
    bindActivityServices(() => createMailboxTestPorts(url, taskQueue)),
  );
}
