import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transformEventsToGraph } from '../../viewer/src/lib/graph-transformer.ts';
import { liveInterval } from '../../viewer/src/lib/live.ts';
import { decodePayload } from '../../viewer/src/lib/payloads.ts';
const event = (id, eventType, attribute, data = {}) => ({
  eventId: String(id),
  eventTime: new Date(1700000000000 + id * 100).toISOString(),
  eventType,
  ...(attribute ? { [attribute]: data } : {}),
});
test('history batches preserve parallel activities and recognize timed-out and pending activities', () => {
  const events = [
    event(1, 'WORKFLOW_EXECUTION_STARTED', 'workflowExecutionStartedEventAttributes', {
      workflowType: { name: 'Group' },
    }),
    event(2, 'WORKFLOW_TASK_STARTED'),
    event(3, 'WORKFLOW_TASK_COMPLETED', 'workflowTaskCompletedEventAttributes', {
      startedEventId: '2',
    }),
    event(4, 'ACTIVITY_TASK_SCHEDULED', 'activityTaskScheduledEventAttributes', {
      activityId: 'prepare',
      workflowTaskCompletedEventId: '3',
      activityType: { name: 'prepare' },
    }),
    event(5, 'ACTIVITY_TASK_COMPLETED', 'activityTaskCompletedEventAttributes', {
      scheduledEventId: '4',
    }),
    event(6, 'WORKFLOW_TASK_STARTED'),
    event(7, 'WORKFLOW_TASK_COMPLETED', 'workflowTaskCompletedEventAttributes', {
      startedEventId: '6',
    }),
    event(8, 'ACTIVITY_TASK_SCHEDULED', 'activityTaskScheduledEventAttributes', {
      activityId: 'configure',
      workflowTaskCompletedEventId: '7',
      activityType: { name: 'configure' },
    }),
    event(9, 'ACTIVITY_TASK_SCHEDULED', 'activityTaskScheduledEventAttributes', {
      activityId: 'group',
      workflowTaskCompletedEventId: '7',
      activityType: { name: 'group' },
    }),
    event(10, 'ACTIVITY_TASK_TIMED_OUT', 'activityTaskTimedOutEventAttributes', {
      scheduledEventId: '8',
      failure: { message: 'timeout' },
    }),
  ];
  const { nodes, edges } = transformEventsToGraph(events, [
    { activityId: 'group', state: 'ACTIVITY_STATE_STARTED', attempt: 2 },
  ]);
  assert.ok(edges.some((e) => e.source === 'activity-4' && e.target === 'activity-8'));
  assert.ok(edges.some((e) => e.source === 'activity-4' && e.target === 'activity-9'));
  assert.ok(!edges.some((e) => e.source === 'activity-8' && e.target === 'activity-9'));
  assert.equal(nodes.find((n) => n.id === 'activity-8').data.status, 'failed');
  assert.equal(nodes.find((n) => n.id === 'activity-9').data.status, 'running');
  assert.equal(nodes.find((n) => n.id === 'activity-9').data.attempt, 2);
});
test('activity timings separate queue wait from execution and handle retries using attempt timestamps', () => {
  const scheduled = event(1, 'ACTIVITY_TASK_SCHEDULED', 'activityTaskScheduledEventAttributes', {
    activityId: 'configure',
  });
  const started = event(4, 'ACTIVITY_TASK_STARTED', 'activityTaskStartedEventAttributes', {
    scheduledEventId: '1',
    attempt: 1,
  });
  const completed = event(9, 'ACTIVITY_TASK_COMPLETED', 'activityTaskCompletedEventAttributes', {
    scheduledEventId: '1',
  });
  const activity = (events, pending) => transformEventsToGraph(events, pending).nodes[0].data;

  const firstAttempt = activity([scheduled, started, completed]);
  assert.equal(firstAttempt.queueWait, 300);
  assert.equal(firstAttempt.duration, 500);

  const queued = activity([scheduled]);
  assert.equal(queued.startTime, undefined);
  assert.equal(queued.queueWait, undefined);
  assert.equal(queued.duration, undefined);

  const retry = activity(
    [scheduled],
    [
      {
        activityId: 'configure',
        state: 'PENDING_ACTIVITY_STATE_STARTED',
        attempt: 2,
        scheduledTime: event(3).eventTime,
        lastStartedTime: started.eventTime,
      },
    ],
  );
  assert.equal(retry.queueWait, 100);
  assert.equal(retry.startTime, started.eventTime);
  const recordedRetry = activity([
    scheduled,
    {
      ...started,
      activityTaskStartedEventAttributes: { scheduledEventId: '1', attempt: 2 },
    },
    completed,
  ]);
  assert.equal(recordedRetry.queueWait, undefined);
  assert.equal(recordedRetry.duration, 500);
});
test('live polling pauses and stops for every terminal status, retaining polling while a run is active', () => {
  const snapshot = (status) => ({ events: [], description: { workflowExecutionInfo: { status } } });
  assert.equal(liveInterval(snapshot('WORKFLOW_EXECUTION_STATUS_RUNNING')), 2000);
  assert.equal(liveInterval(snapshot('RUNNING'), false), false);
  for (const status of [
    'COMPLETED',
    'FAILED',
    'CANCELED',
    'TERMINATED',
    'TIMED_OUT',
    'CONTINUED_AS_NEW',
    2,
    3,
  ])
    assert.equal(liveInterval(snapshot(status)), false);
});
test('child nodes follow their initiating event and link to the observed run', () => {
  const initiated = event(
    2,
    'START_CHILD_WORKFLOW_EXECUTION_INITIATED',
    'startChildWorkflowExecutionInitiatedEventAttributes',
    {
      workflowType: { name: 'provisionRoomMailboxWorkflow' },
      workflowId: 'room-child',
      taskQueue: { name: 'bulk' },
    },
  );
  const started = event(
    3,
    'CHILD_WORKFLOW_EXECUTION_STARTED',
    'childWorkflowExecutionStartedEventAttributes',
    {
      initiatedEventId: '2',
      namespace: 'rooms',
      workflowExecution: { workflowId: 'room-child', runId: 'initial-child-run' },
    },
  );
  const child = (...events) => transformEventsToGraph([initiated, ...events]).nodes[0].data;
  assert.equal(child().status, 'scheduled');
  assert.equal(child(started).status, 'running');
  assert.equal(child(started).childWorkflow.runId, 'initial-child-run');
  const completed = child(
    started,
    event(
      7,
      'CHILD_WORKFLOW_EXECUTION_COMPLETED',
      'childWorkflowExecutionCompletedEventAttributes',
      {
        initiatedEventId: '2',
        namespace: 'rooms',
        workflowExecution: { workflowId: 'room-child', runId: 'completed-child-run' },
      },
    ),
  );
  assert.equal(completed.status, 'completed');
  assert.equal(completed.duration, 400);
  assert.equal(completed.childWorkflow.runId, 'completed-child-run');
  assert.equal(child(started, event(8, 'WORKFLOW_EXECUTION_TERMINATED')).status, 'unknown');
  const failed = child(
    event(
      4,
      'START_CHILD_WORKFLOW_EXECUTION_FAILED',
      'startChildWorkflowExecutionFailedEventAttributes',
      {
        initiatedEventId: '2',
        cause: 'START_CHILD_WORKFLOW_EXECUTION_FAILED_CAUSE_WORKFLOW_ALREADY_EXISTS',
      },
    ),
  );
  assert.equal(failed.status, 'failed');
  assert.equal(failed.childWorkflow.runId, undefined);
  assert.match(failed.lastFailure.cause, /WORKFLOW_ALREADY_EXISTS$/);
});
test('payloads decode default JSON without losing custom encoded payloads', () => {
  const metadata = { encoding: Buffer.from('json/plain').toString('base64') };
  assert.deepEqual(
    decodePayload({
      metadata,
      data: Buffer.from('{"owner":"demo","capacity":8}').toString('base64'),
    }),
    { owner: 'demo', capacity: 8 },
  );
  assert.equal(
    decodePayload({ metadata: { encoding: Buffer.from('binary/null').toString('base64') } }),
    null,
  );
  assert.equal(
    decodePayload({
      metadata: { encoding: Buffer.from('binary/encrypted').toString('base64') },
      data: 'AAAA',
    }).base64,
    'AAAA',
  );
});
