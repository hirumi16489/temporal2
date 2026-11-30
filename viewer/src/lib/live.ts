import type { WorkflowSnapshot } from '../types/schema';
import { statusLabel } from './execution';
export function workflowStatus(snapshot?: WorkflowSnapshot): string {
  // History can close between Describe and History HTTP requests. Its terminal event wins.
  const terminal = snapshot?.events.find((event) =>
    /^WORKFLOW_EXECUTION_(COMPLETED|FAILED|CANCELED|TERMINATED|TIMED_OUT|CONTINUED_AS_NEW)$/.test(
      event.eventType.replace(/^EVENT_TYPE_/, ''),
    ),
  );
  if (terminal)
    return terminal.eventType.replace(/^EVENT_TYPE_/, '').replace('WORKFLOW_EXECUTION_', '');
  return statusLabel(
    snapshot?.description.workflowExecutionInfo?.status ??
      snapshot?.description.executionInfo?.status,
  );
}
export function liveInterval(
  snapshot?: WorkflowSnapshot,
  enabled = true,
  interval = 2000,
): number | false {
  if (!enabled) return false;
  const status = workflowStatus(snapshot);
  if (!['RUNNING', 'PAUSED', 'UNKNOWN'].includes(status)) return false;
  const closed = snapshot?.events.some((event) =>
    /^WORKFLOW_EXECUTION_(COMPLETED|FAILED|CANCELED|TERMINATED|TIMED_OUT|CONTINUED_AS_NEW)$/.test(
      event.eventType.replace(/^EVENT_TYPE_/, ''),
    ),
  );
  return closed ? false : interval;
}
