import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkflowTypes } from '../../src/mailbox/application/contracts/index';
import { activityQueue, routesFor, workflowQueue } from '../../src/routing/index';
import { workerConfig } from '../../src/platform/worker-runtime/config';
import { workers } from '../../workers/catalog';

test('list valid placements from worker registration and resolve their default and override routes', () => {
  assert.equal(
    workflowQueue(WorkflowTypes.PERSONAL),
    workers['latency-sensitive-requests'].taskQueue,
  );
  assert.equal(workflowQueue(WorkflowTypes.GROUP), workers.bulk.taskQueue);
  assert.deepEqual(routesFor('activity', 'configureMailbox'), [
    {
      worker: 'latency-sensitive-requests',
      taskQueue: workers['latency-sensitive-requests'].taskQueue,
      default: false,
    },
    { worker: 'bulk', taskQueue: workers.bulk.taskQueue, default: true },
  ]);
  assert.equal(activityQueue('configureMailbox'), workers.bulk.taskQueue);
  assert.equal(
    activityQueue('configureMailbox', 'latency-sensitive-requests'),
    workers['latency-sensitive-requests'].taskQueue,
  );
  assert.equal(
    activityQueue('configureMailbox', workers['latency-sensitive-requests'].taskQueue),
    workers['latency-sensitive-requests'].taskQueue,
  );
  assert.throws(
    () => activityQueue('provisionMailboxDistributionGroup', 'latency-sensitive-requests'),
    /Eligible workers: bulk/,
  );
  assert.throws(
    () => workflowQueue(WorkflowTypes.GROUP, 'latency-sensitive-requests'),
    /Eligible workers: bulk/,
  );
});

test('apply per-Pod slot settings while retaining the worker registration', () => {
  const config = workerConfig('latency-sensitive-requests', {
    ACTIVITY_CONCURRENCY: '6',
    WORKFLOW_TASK_CONCURRENCY: '12',
  });
  assert.equal(config.activitySlots, 6);
  assert.equal(config.workflowSlots, 12);
  assert.deepEqual(config.activities, workers['latency-sensitive-requests'].activities);
  assert.throws(
    () => workerConfig('latency-sensitive-requests', { ACTIVITY_CONCURRENCY: '0' }),
    /positive integer/,
  );
  assert.throws(() => workerConfig('bulk', { WORKFLOW_TASK_CONCURRENCY: '1' }), /at least 2/);
});
