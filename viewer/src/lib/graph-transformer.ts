import type { Node, Edge } from 'reactflow';
import type { HistoryEvent, PendingActivity } from '../types/schema';
import type { LogicalNodeData } from '../components/workflow/WorkflowNode';
import dagre from 'dagre';
import { pendingStatus } from './execution';
import { resetMarker } from '../../history.mjs';

function elapsedBetween(from?: string, to?: string): number | undefined {
  if (!from || !to) return undefined;
  const elapsed = Date.parse(to) - Date.parse(from);
  return Number.isFinite(elapsed) && elapsed >= 0 ? elapsed : undefined;
}

function childEndAttributes(event?: HistoryEvent) {
  return (
    event?.startChildWorkflowExecutionFailedEventAttributes ??
    event?.childWorkflowExecutionCompletedEventAttributes ??
    event?.childWorkflowExecutionFailedEventAttributes ??
    event?.childWorkflowExecutionTimedOutEventAttributes ??
    event?.childWorkflowExecutionCanceledEventAttributes ??
    event?.childWorkflowExecutionTerminatedEventAttributes
  );
}

// Edges follow observed workflow-task command batches, not guessed timestamp order.
// They express execution causality; arbitrary business dependencies aren't recoverable from history.
export function transformEventsToGraph(
  events: HistoryEvent[],
  pendingActivities: PendingActivity[] = [],
  runId?: string,
): { nodes: Node<LogicalNodeData>[]; edges: Edge[] } {
  const nodes: Node<LogicalNodeData>[] = [],
    edges: Edge[] = [];
  const operations: { node: Node<LogicalNodeData>; command: string; end?: HistoryEvent }[] = [];
  const index = new Map(events.map((event, i) => [String(event.eventId), i]));
  const type = (event: HistoryEvent) => event.eventType.replace(/^EVENT_TYPE_/, '');
  const start = events.find((event) => type(event) === 'WORKFLOW_EXECUTION_STARTED');
  const close = events.find((event) =>
    /^WORKFLOW_EXECUTION_(COMPLETED|FAILED|CANCELED|TERMINATED|TIMED_OUT|CONTINUED_AS_NEW)$/.test(
      type(event),
    ),
  );
  const childLifecycle = new Map<string, { started?: HistoryEvent; end?: HistoryEvent }>();
  for (const event of events) {
    const started = event.childWorkflowExecutionStartedEventAttributes;
    const initiatedId = (started ?? childEndAttributes(event))?.initiatedEventId;
    if (initiatedId === undefined) continue;
    const key = String(initiatedId);
    const lifecycle = childLifecycle.get(key) ?? {};
    if (started) lifecycle.started = event;
    else lifecycle.end = event;
    childLifecycle.set(key, lifecycle);
  }
  const status = (event?: HistoryEvent): LogicalNodeData['status'] =>
    !event
      ? 'running'
      : type(event).endsWith('COMPLETED') || type(event).endsWith('FIRED')
        ? 'completed'
        : type(event).endsWith('CANCELED')
          ? 'canceled'
          : 'failed';
  const make = (id: string, data: LogicalNodeData) => {
    const node = { id, type: 'workflowNode', data, position: { x: 0, y: 0 } };
    nodes.push(node);
    return node;
  };
  if (start)
    make('workflow', {
      id: 'start',
      label:
        'Start: ' +
        (start.workflowExecutionStartedEventAttributes?.workflowType?.name ?? 'Workflow'),
      type: 'workflow',
      status: 'completed',
      startTime: start.eventTime,
      rawEvents: [start],
    });
  const reset = resetMarker(events, runId);
  for (const event of events) {
    if (type(event) === 'START_CHILD_WORKFLOW_EXECUTION_INITIATED') {
      const attrs = event.startChildWorkflowExecutionInitiatedEventAttributes;
      const { started, end } = childLifecycle.get(String(event.eventId)) ?? {};
      const startedAttrs = started?.childWorkflowExecutionStartedEventAttributes;
      const endAttrs = childEndAttributes(end);
      const execution = endAttrs?.workflowExecution ?? startedAttrs?.workflowExecution;
      const workflowId = execution?.workflowId ?? attrs?.workflowId;
      const childNamespace = endAttrs?.namespace || startedAttrs?.namespace || attrs?.namespace;
      let childStatus: LogicalNodeData['status'] = started ? 'running' : 'scheduled';
      if (end) {
        const outcome = type(end);
        childStatus = outcome.endsWith('_TIMED_OUT')
          ? 'timed-out'
          : outcome.endsWith('_TERMINATED')
            ? 'terminated'
            : status(end);
      } else if (close) childStatus = 'unknown';
      const node = make('child-workflow-' + event.eventId, {
        id: workflowId ?? String(event.eventId),
        label: attrs?.workflowType?.name ?? 'Child workflow',
        type: 'child-workflow',
        childWorkflow: workflowId
          ? { workflowId, runId: execution?.runId, namespace: childNamespace }
          : undefined,
        status: childStatus,
        startTime: started?.eventTime,
        duration: elapsedBetween(started?.eventTime, end?.eventTime),
        queueName: attrs?.taskQueue?.name,
        lastFailure: endAttrs?.cause ? { cause: endAttrs.cause } : undefined,
        rawEvents: [event, started, end].filter(Boolean) as HistoryEvent[],
      });
      operations.push({ node, command: String(attrs?.workflowTaskCompletedEventId ?? ''), end });
      continue;
    }
    const activity = type(event) === 'ACTIVITY_TASK_SCHEDULED',
      timer = type(event) === 'TIMER_STARTED';
    if (!activity && !timer) continue;
    const attrs = activity
      ? event.activityTaskScheduledEventAttributes
      : event.timerStartedEventAttributes;
    const terminal = events.find((other) => {
      if (activity && /^ACTIVITY_TASK_(COMPLETED|FAILED|TIMED_OUT|CANCELED)$/.test(type(other))) {
        const a =
          other.activityTaskCompletedEventAttributes ??
          other.activityTaskFailedEventAttributes ??
          other.activityTaskTimedOutEventAttributes ??
          other.activityTaskCanceledEventAttributes;
        return String(a?.scheduledEventId) === String(event.eventId);
      }
      return (
        timer &&
        /^TIMER_(FIRED|CANCELED)$/.test(type(other)) &&
        String(
          (other.timerFiredEventAttributes ?? other.timerCanceledEventAttributes)?.startedEventId,
        ) === String(event.eventId)
      );
    });
    const started = activity
      ? events.find(
          (other) =>
            type(other) === 'ACTIVITY_TASK_STARTED' &&
            String(other.activityTaskStartedEventAttributes?.scheduledEventId) ===
              String(event.eventId),
        )
      : undefined;
    const pending =
      activity && !terminal && !close
        ? pendingActivities.find((item) => String(item.activityId) === String(attrs?.activityId))
        : undefined;
    const operationStatus = terminal
      ? status(terminal)
      : close
        ? type(close).endsWith('CANCELED') || type(close).endsWith('TERMINATED')
          ? 'canceled'
          : 'failed'
        : timer
          ? 'running'
          : pendingStatus(pending, !!started);
    const attempt = pending?.attempt ?? started?.activityTaskStartedEventAttributes?.attempt;
    const pauseRequested =
      pending?.state === 5 || String(pending?.state).endsWith('_PAUSE_REQUESTED');
    const startTime = activity
      ? ((operationStatus === 'running' || pauseRequested ? pending?.lastStartedTime : undefined) ??
        started?.eventTime)
      : event.eventTime;
    // History records the original schedule and only the final attempt's start after retries.
    // While an attempt is pending, Describe supplies the schedule for that attempt.
    const scheduledTime =
      pending?.scheduledTime ?? ((attempt ?? 1) <= 1 ? event.eventTime : undefined);
    const node = make((activity ? 'activity-' : 'timer-') + event.eventId, {
      id: String(attrs?.activityId ?? attrs?.timerId ?? event.eventId),
      label: activity
        ? (attrs?.activityType?.name ?? 'Activity')
        : `Wait ${attrs?.startToFireTimeout ?? ''}`,
      type: activity ? 'activity' : 'timer',
      status: operationStatus,
      pendingActivity: pending,
      reused:
        activity &&
        operationStatus === 'completed' &&
        terminal &&
        reset &&
        BigInt(terminal.eventId) < BigInt(reset.eventId)
          ? {
              sourceRunId: reset.workflowTaskFailedEventAttributes?.baseRunId,
              resetEventId: reset.eventId,
            }
          : undefined,
      startTime,
      queueWait: activity ? elapsedBetween(scheduledTime, startTime) : undefined,
      duration: elapsedBetween(startTime, terminal?.eventTime),
      queueName: attrs?.taskQueue?.name,
      attempt,
      lastFailure: pending?.lastFailure,
      rawEvents: [event, started, terminal].filter(Boolean) as HistoryEvent[],
    });
    operations.push({
      node,
      command: String(attrs?.workflowTaskCompletedEventId ?? ''),
      end: terminal,
    });
  }
  const batches = new Map<string, typeof operations>();
  for (const operation of operations) {
    const batch = batches.get(operation.command) ?? [];
    batch.push(operation);
    batches.set(operation.command, batch);
  }
  const link = (source: string, target: string) => {
    if (source === target) return;
    edges.push({
      id: `e-${source}-${target}`,
      source,
      target,
      type: 'smoothstep',
      animated: ['running', 'waiting', 'retrying'].includes(
        nodes.find((node) => node.id === target)?.data.status ?? '',
      ),
      style: { stroke: '#94a3b8', strokeWidth: 2 },
    });
  };
  for (const [command, batch] of batches) {
    const commandIndex = index.get(command) ?? -1;
    const completedTask = events[commandIndex];
    const startedIndex =
      index.get(String(completedTask?.workflowTaskCompletedEventAttributes?.startedEventId)) ??
      commandIndex;
    let previousStarted = -1;
    for (let i = startedIndex - 1; i >= 0; i--)
      if (type(events[i]) === 'WORKFLOW_TASK_STARTED') {
        previousStarted = i;
        break;
      }
    const causes = operations.filter(
      (operation) =>
        operation.end &&
        (index.get(String(operation.end.eventId)) ?? -1) > previousStarted &&
        (index.get(String(operation.end.eventId)) ?? Infinity) < startedIndex,
    );
    for (const operation of batch) {
      if (causes.length) for (const cause of causes) link(cause.node.id, operation.node.id);
      else if (start) link('workflow', operation.node.id);
    }
  }
  if (close) {
    const closeStatus = type(close).endsWith('CONTINUED_AS_NEW') ? 'completed' : status(close);
    make('workflow-end', {
      id: 'end',
      label: type(close).replace('WORKFLOW_EXECUTION_', '').replaceAll('_', ' '),
      type: 'workflow',
      status: closeStatus,
      startTime: close.eventTime,
      rawEvents: [close],
    });
    const sinks = operations.filter(
      (operation) => !edges.some((edge) => edge.source === operation.node.id),
    );
    for (const operation of sinks) link(operation.node.id, 'workflow-end');
    if (!operations.length && start) link('workflow', 'workflow-end');
  }
  const graph = new dagre.graphlib.Graph();
  graph.setGraph({ rankdir: 'TB', ranksep: 65, nodesep: 35 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of nodes) graph.setNode(node.id, { width: 340, height: 130 });
  for (const edge of edges) graph.setEdge(edge.source, edge.target);
  dagre.layout(graph);
  return {
    nodes: nodes.map((node) => ({
      ...node,
      position: { x: graph.node(node.id).x - 170, y: graph.node(node.id).y - 65 },
    })),
    edges,
  };
}
