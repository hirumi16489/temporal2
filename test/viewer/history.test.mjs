import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetMarker, resetPoints, runLineage, visibilityLiteral } from '../../viewer/history.mjs';

const start = {
  eventId: '1',
  eventType: 'EVENT_TYPE_WORKFLOW_EXECUTION_STARTED',
  workflowExecutionStartedEventAttributes: {
    originalExecutionRunId: 'first',
    firstExecutionRunId: 'first',
  },
};
const fork = (id, source, newRun) => ({
  eventId: String(id),
  eventType: 'EVENT_TYPE_WORKFLOW_TASK_FAILED',
  workflowTaskFailedEventAttributes: {
    cause: 'WORKFLOW_TASK_FAILED_CAUSE_RESET_WORKFLOW',
    baseRunId: source,
    newRunId: newRun,
  },
});

test('reset lineage belongs to the identified run, including a newer reset from an earlier branch', () => {
  const oldMarker = fork(7, 'first', 'second');
  const newMarker = fork(15, 'second', 'third');
  assert.equal(resetMarker([start, oldMarker, newMarker], 'third'), newMarker);
  assert.equal(resetMarker([start, oldMarker], 'unrelated'), undefined);
  assert.deepEqual(runLineage([start, oldMarker, newMarker], 'third'), {
    firstRunId: 'first',
    relation: { kind: 'reset', sourceRunId: 'second', resetEventId: '15', reason: undefined },
  });
  assert.deepEqual(
    runLineage(
      [
        {
          ...start,
          workflowExecutionStartedEventAttributes: {
            firstExecutionRunId: 'first',
            continuedExecutionRunId: 'third',
            initiator: 'CONTINUE_AS_NEW_INITIATOR_RETRY',
          },
        },
      ],
      'fourth',
    ),
    {
      firstRunId: 'first',
      relation: { kind: 'retry', sourceRunId: 'third' },
    },
  );
  assert.equal(runLineage([start], 'first').relation, undefined);
});

test('a failed activity suggests its scheduling Workflow Task rather than the failure event', () => {
  const events = [
    start,
    { eventId: '2', eventType: 'WORKFLOW_TASK_COMPLETED', eventTime: '2026-01-01T00:00:00Z' },
    {
      eventId: '3',
      eventType: 'ACTIVITY_TASK_SCHEDULED',
      activityTaskScheduledEventAttributes: {
        workflowTaskCompletedEventId: '2',
        activityType: { name: 'configureMailbox' },
      },
    },
    {
      eventId: '4',
      eventType: 'ACTIVITY_TASK_FAILED',
      activityTaskFailedEventAttributes: { scheduledEventId: '3' },
    },
    { eventId: '5', eventType: 'WORKFLOW_TASK_COMPLETED' },
    { eventId: '6', eventType: 'WORKFLOW_EXECUTION_FAILED' },
  ];
  const points = resetPoints(events);
  assert.deepEqual(
    points.map((point) => point.eventId),
    ['5', '2'],
  );
  assert.deepEqual(points.find((point) => point.recommended)?.activities, ['configureMailbox']);
  assert.equal(visibilityLiteral("mailbox'o"), "'mailbox''o'");
});
