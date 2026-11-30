import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { createTestWorker } from '../helpers/workers';
import { workers } from '../../workers/catalog';
import { WorkflowTypes } from '../../src/mailbox/application/contracts/index';
import { workflowQueue } from '../../src/routing/index';
import { createMailboxTestServer } from '../../demo/src/simulator/index';
import { example } from '../../demo/src/fixtures/index';

test(
  'real Temporal executes all workflows, retries safely and reserves personal capacity during bulk saturation',
  { timeout: 180_000 },
  async () => {
    let gateEnabled = false,
      arrivals = 0;
    let releaseGate!: () => void;
    let occupied!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });
    const standardOccupied = new Promise<void>((resolve) => {
      occupied = resolve;
    });
    const server = createMailboxTestServer(undefined, {
      async beforeOperation({ pool, path }) {
        if (gateEnabled && pool === workers.bulk.taskQueue && path === '/mailboxes') {
          arrivals++;
          if (arrivals === 2) occupied();
          await gate;
        }
      },
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + (server.address() as any).port;
    let env: TestWorkflowEnvironment | undefined;
    try {
      env = await TestWorkflowEnvironment.createLocal();
      const latencySensitiveWorker = await createTestWorker(
        env.nativeConnection,
        'latency-sensitive-requests',
        url,
      );
      const bulkWorker = await createTestWorker(env.nativeConnection, 'bulk', url);
      await latencySensitiveWorker.runUntil(() =>
        bulkWorker.runUntil(async () => {
          for (const kind of ['PERSONAL', 'ROOM', 'GROUP'] as const) {
            const input = example(kind, 'test-' + kind);
            server.setScenario(input.requestId, { latencyMs: 5, propagationMs: 100 });
            const result = await env!.client.workflow.execute(WorkflowTypes[kind], {
              args: [input],
              taskQueue: workflowQueue(WorkflowTypes[kind]),
              workflowId: input.requestId,
            });
            assert.equal(result.status, 'READY');
          }
          const retry = example('PERSONAL', 'retry');
          server.setScenario(retry.requestId, {
            latencyMs: 5,
            propagationMs: 0,
            failProvisionAttempts: 2,
          });
          await env!.client.workflow.execute(WorkflowTypes.PERSONAL, {
            args: [retry],
            taskQueue: workflowQueue(WorkflowTypes.PERSONAL),
            workflowId: retry.requestId,
          });
          const lost = example('PERSONAL', 'lost');
          server.setScenario(lost.requestId, {
            latencyMs: 5,
            propagationMs: 0,
            failAfterConfigurationCommit: true,
          });
          await env!.client.workflow.execute(WorkflowTypes.PERSONAL, {
            args: [lost],
            taskQueue: workflowQueue(WorkflowTypes.PERSONAL),
            workflowId: lost.requestId,
          });
          const failure = example('GROUP', 'failure');
          server.setScenario(failure.requestId, {
            latencyMs: 5,
            propagationMs: 0,
            failConfiguration: true,
          });
          await assert.rejects(
            env!.client.workflow.execute(WorkflowTypes.GROUP, {
              args: [failure],
              taskQueue: workflowQueue(WorkflowTypes.GROUP),
              workflowId: failure.requestId,
            }),
          );
          const status = await env!.client.workflow
            .getHandle(failure.requestId)
            .query<any>('provisioningStatus');
          assert.equal(status.phase, 'FAILED');
          assert.equal(status.groupProvisioned, true);
          let state = (await (await fetch(url + '/state')).json()) as any;
          assert.deepEqual(
            state.events
              .filter((e: any) => e.identity === retry.identity && e.path === '/mailboxes')
              .map((e: any) => e.attempt),
            [1, 2, 3],
          );
          assert.equal(
            state.events.filter(
              (e: any) => e.identity === failure.identity && e.path === '/configure',
            ).length,
            1,
          );
          assert.equal(state.mailboxes[lost.identity].configured, true);
          assert.deepEqual(state.mailboxes['test-ROOM@example.invalid'].appliedRoom, {
            location: 'Example office',
            capacity: 8,
          });
          assert.ok(state.groups[failure.group!.identity]);
          // Hold both bulk Activity slots at the HTTP boundary; personal must still complete.
          gateEnabled = true;
          const bulk = await Promise.all(
            [0, 1].map(async (index) => {
              const input = example('ROOM', 'saturated-' + index);
              server.setScenario(input.requestId, { latencyMs: 0, propagationMs: 0 });
              return env!.client.workflow.start(WorkflowTypes.ROOM, {
                args: [input],
                taskQueue: workflowQueue(WorkflowTypes.ROOM),
                workflowId: input.requestId,
              });
            }),
          );
          const deadline = new Promise<never>((_, reject) => {
            const timer = setTimeout(() => reject(new Error('Bulk slots did not fill')), 10_000);
            timer.unref();
          });
          await Promise.race([standardOccupied, deadline]);
          const urgent = example('PERSONAL', 'urgent');
          server.setScenario(urgent.requestId, { latencyMs: 0, propagationMs: 0 });
          const urgentResult = await env!.client.workflow.execute(WorkflowTypes.PERSONAL, {
            args: [urgent],
            taskQueue: workflowQueue(WorkflowTypes.PERSONAL),
            workflowId: urgent.requestId,
          });
          assert.equal(urgentResult.status, 'READY');
          state = (await (await fetch(url + '/state')).json()) as any;
          assert.equal(
            state.activeByPool[workers.bulk.taskQueue],
            2,
            'bulk slots remain occupied while urgent work completes',
          );
          assert.equal(state.mailboxes['saturated-0@example.invalid'], undefined);
          releaseGate();
          gateEnabled = false;
          await Promise.all(bulk.map((handle) => handle.result()));
          // Burst uses the same pool for every personal execution, without exceeding 4 slots.
          await Promise.all(
            Array.from({ length: 10 }, (_, index) => {
              const input = example('PERSONAL', 'burst-' + index);
              server.setScenario(input.requestId, { latencyMs: 30, propagationMs: 0 });
              return env!.client.workflow.execute(WorkflowTypes.PERSONAL, {
                args: [input],
                taskQueue: workflowQueue(WorkflowTypes.PERSONAL),
                workflowId: input.requestId,
              });
            }),
          );
          state = (await (await fetch(url + '/state')).json()) as any;
          assert.ok(state.peakByPool[workers['latency-sensitive-requests'].taskQueue] <= 4);
          assert.equal(state.peakByPool[workers.bulk.taskQueue], 2);
          assert.equal(Object.keys(state.mailboxes).length, 19);
        }),
      );
    } finally {
      releaseGate();
      await env?.teardown();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
);
