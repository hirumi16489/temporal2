import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import type { Client, WorkflowHandle } from '@temporalio/client';
import { WorkflowTypes } from '../../../src/mailbox/application/contracts/index';
import { workerConfig } from '../../../src/platform/worker-runtime/config';
import { workflowQueue } from '../../../src/routing/index';
import { configureScenario, example } from '../fixtures/index';

const scheduled = 1; // PENDING_ACTIVITY_STATE_SCHEDULED
const started = 2; // PENDING_ACTIVITY_STATE_STARTED

async function allPending(handles: WorkflowHandle[], activity: string, state: number) {
  const descriptions = await Promise.all(handles.map((handle) => handle.describe()));
  return descriptions.every((description) =>
    description.raw.pendingActivities?.some(
      (pending) => pending.activityType?.name === activity && pending.state === state,
    ),
  );
}

async function waitForPending(handles: WorkflowHandle[], activity: string, state: number) {
  const deadline = Date.now() + 120_000;
  do {
    if (await allPending(handles, activity, state)) return;
    await setTimeout(50);
  } while (Date.now() < deadline);
  throw new Error(
    `Expected ${handles.length} pending ${activity} activities in state ${state}. Run with the managed local stack and matching worker slot settings.`,
  );
}

async function waitForFirstActivityStart(handle: WorkflowHandle) {
  const deadline = Date.now() + 120_000;
  do {
    const history = await handle.fetchHistory();
    if (history.events?.some((event) => event.activityTaskStartedEventAttributes)) return;
    await setTimeout(50);
  } while (Date.now() < deadline);
  throw new Error('No Activity started for ' + handle.workflowId);
}

async function firstActivityStart(handle: WorkflowHandle) {
  const history = await handle.fetchHistory();
  const event = history.events?.find((entry) => entry.activityTaskStartedEventAttributes);
  const stamp = event?.eventTime;
  if (!stamp?.seconds) throw new Error('Missing Activity start in ' + handle.workflowId);
  return BigInt(stamp.seconds.toString()) * 1_000_000_000n + BigInt(stamp.nanos ?? 0);
}

export async function dispatchDemo(client: Client, scenario: 'priority' | 'isolation') {
  const backendUrl = process.env.MAILBOX_TEST_BACKEND_URL ?? 'http://127.0.0.1:3001';
  const bulk = workerConfig('bulk');
  const capacity = bulk.activitySlots! * bulk.localReplicas;
  const prefix = scenario + '-' + randomUUID().slice(0, 8);
  const settings = { latencyMs: 0, propagationMs: 0 };
  const holders = Array.from({ length: capacity }, (_, index) => prefix + '-holder-' + (index + 1));
  const held = new Set(holders);
  async function release(id: string) {
    if (!held.has(id)) return;
    await configureScenario(backendUrl, id, settings);
    held.delete(id);
  }
  const startRoom = (id: string, priorityKey?: number) =>
    client.workflow.start(WorkflowTypes.ROOM, {
      args: [example('ROOM', id)],
      workflowId: 'mailbox-' + id,
      taskQueue: bulk.taskQueue,
      ...(priorityKey === undefined ? {} : { priority: { priorityKey } }),
    });

  try {
    await Promise.all(
      holders.map((id) =>
        configureScenario(backendUrl, id, { ...settings, holdProvisioning: true }),
      ),
    );
    const blockers = await Promise.all(holders.map((id) => startRoom(id)));
    await waitForPending(blockers, 'provisionMailbox', started);
    console.log(`All ${capacity} bulk Activity slots are occupied on ${bulk.taskQueue}.`);
    console.log('Search the viewer for mailbox-' + prefix + ' to see these runs.');

    if (scenario === 'isolation') {
      const id = prefix + '-personal';
      await configureScenario(backendUrl, id, settings);
      const queue = workflowQueue(WorkflowTypes.PERSONAL);
      const submittedAt = Date.now();
      const personal = await client.workflow.start(WorkflowTypes.PERSONAL, {
        args: [example('PERSONAL', id)],
        workflowId: 'mailbox-' + id,
        taskQueue: queue,
      });
      const result = await personal.result();
      if (result.status !== 'READY' || !(await allPending(blockers, 'provisionMailbox', started)))
        throw new Error(
          'The personal request did not complete while all bulk slots were occupied.',
        );
      console.log(
        `PASS ${personal.workflowId} reached READY on ${queue} while all bulk slots remained occupied (${Date.now() - submittedAt} ms).`,
      );
      const response = await fetch(backendUrl + '/state');
      if (!response.ok) throw new Error('Could not read simulator counters: ' + response.status);
      const { peakByPool } = (await response.json()) as { peakByPool: Record<string, number> };
      console.log('Backend peak calls per pool:', peakByPool);
    } else {
      const low = await Promise.all(
        Array.from({ length: 5 }, (_, index) => startRoom(prefix + '-low-' + (index + 1), 5)),
      );
      await waitForPending(low, 'prepareMailboxProvisioning', scheduled);
      const urgent = await startRoom(prefix + '-urgent', 1);
      await waitForPending([urgent], 'prepareMailboxProvisioning', scheduled);
      if (!(await allPending(blockers, 'provisionMailbox', started)))
        throw new Error(
          'A bulk slot was released before the urgent and low-priority work was queued.',
        );
      console.log(
        'Five priority-5 requests are queued. The priority-1 request arrived last and is also waiting for a slot.',
      );
      await release(holders[0]);
      await waitForFirstActivityStart(urgent);
      await Promise.all([...held].map(release));
      await Promise.all([urgent, ...low].map((handle) => handle.result()));
      const order = await Promise.all(
        [urgent, ...low].map(async (handle) => ({
          workflowId: handle.workflowId,
          startedAt: await firstActivityStart(handle),
        })),
      );
      order.sort((a, b) => (a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0));
      console.log('First Activity dispatch order on the shared queue:');
      order.forEach(({ workflowId }, index) => console.log(index + 1, workflowId));
      if (order[0].workflowId !== urgent.workflowId || order[0].startedAt === order[1].startedAt)
        throw new Error(
          'Urgent work did not dispatch first. Use the managed local server to verify ordering within one partition.',
        );
      console.log('PASS priority 1 overtook all five priority-5 requests on the same queue.');
    }
    await Promise.all([...held].map(release));
    await Promise.all(blockers.map((handle) => handle.result()));
    console.log('All bulk workflows completed.');
  } finally {
    await Promise.allSettled([...held].map(release));
  }
}
