/** Temporal history helpers shared by the HTTP server and the browser. */
export function eventName(event) {
  return String(event?.eventType ?? '').replace(/^EVENT_TYPE_/, '');
}
export function eventAttributes(event) {
  return event
    ? (Object.entries(event).find(([key]) => key.endsWith('EventAttributes'))?.[1] ?? {})
    : {};
}

export function resetMarker(events, runId) {
  return events.findLast((event) => {
    if (eventName(event) !== 'WORKFLOW_TASK_FAILED') return false;
    const attributes = eventAttributes(event);
    return (
      ['WORKFLOW_TASK_FAILED_CAUSE_RESET_WORKFLOW', 'RESET_WORKFLOW', '20'].includes(
        String(attributes.cause),
      ) &&
      (!runId || !attributes.newRunId || attributes.newRunId === runId)
    );
  });
}

export function runLineage(events, runId) {
  const start = events.find((event) => eventName(event) === 'WORKFLOW_EXECUTION_STARTED');
  const initial = eventAttributes(start);
  const reset = resetMarker(events, runId);
  const fork = eventAttributes(reset);
  const firstRunId = initial.firstExecutionRunId || initial.originalExecutionRunId;
  if (reset) {
    return {
      firstRunId,
      relation: {
        kind: 'reset',
        sourceRunId: fork.baseRunId || undefined,
        resetEventId: String(reset.eventId),
        reason: fork.failure?.message || undefined,
      },
    };
  }
  if (!initial.continuedExecutionRunId || initial.continuedExecutionRunId === runId)
    return { firstRunId };
  const initiator = String(initial.initiator ?? '');
  const kind =
    initiator.endsWith('RETRY') || initiator === '2'
      ? 'retry'
      : initiator.endsWith('CRON_SCHEDULE') || initiator === '3'
        ? 'cron'
        : initiator.endsWith('WORKFLOW') || initiator === '1'
          ? 'continue-as-new'
          : 'continued';
  return { firstRunId, relation: { kind, sourceRunId: initial.continuedExecutionRunId } };
}

/** Every listed point is a Temporal Workflow Task event, never an Activity event. */
export function resetPoints(events) {
  const scheduled = events.filter((event) => eventName(event) === 'ACTIVITY_TASK_SCHEDULED');
  const commands = new Map();
  for (const event of scheduled) {
    const attributes = eventAttributes(event);
    const id = String(attributes.workflowTaskCompletedEventId ?? '');
    if (id)
      commands.set(id, [...(commands.get(id) ?? []), attributes.activityType?.name ?? 'Activity']);
  }
  const lastFailure = events.findLast((event) =>
    ['ACTIVITY_TASK_FAILED', 'ACTIVITY_TASK_TIMED_OUT'].includes(eventName(event)),
  );
  const failedSchedule = scheduled.find(
    (event) => String(event.eventId) === String(eventAttributes(lastFailure).scheduledEventId),
  );
  const recommended = String(eventAttributes(failedSchedule).workflowTaskCompletedEventId ?? '');
  return events
    .filter((event) =>
      /^WORKFLOW_TASK_(COMPLETED|FAILED|TIMED_OUT|STARTED)$/.test(eventName(event)),
    )
    .map((event) => {
      const eventId = String(event.eventId);
      return {
        eventId,
        eventTime: event.eventTime,
        type: eventName(event),
        activities: [...new Set(commands.get(eventId) ?? [])],
        recommended: recommended === eventId,
      };
    })
    .reverse();
}

export function visibilityLiteral(value) {
  // The List Filter language uses quoted string literals. Escape backslashes first.
  return "'" + value.replaceAll('\\', '\\\\').replaceAll("'", "''") + "'";
}
