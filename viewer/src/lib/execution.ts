import type { WorkflowExecutionInfo, PendingActivity, WorkflowSnapshot } from '../types/schema';
import type { LogicalNodeData } from '../components/workflow/WorkflowNode';
import { decodePayload } from './payloads';

export function executionInfo(snapshot?: WorkflowSnapshot): WorkflowExecutionInfo | undefined {
  return snapshot?.description.workflowExecutionInfo ?? snapshot?.description.executionInfo;
}
export function statusLabel(value?: string | number): string {
  if (typeof value === 'number')
    return (
      [
        'UNKNOWN',
        'RUNNING',
        'COMPLETED',
        'FAILED',
        'CANCELED',
        'TERMINATED',
        'CONTINUED_AS_NEW',
        'TIMED_OUT',
        'PAUSED',
      ][value] ?? 'UNKNOWN'
    );
  return String(value ?? 'UNKNOWN')
    .replace('WORKFLOW_EXECUTION_STATUS_', '')
    .toUpperCase()
    .replace('CANCELLED', 'CANCELED');
}
export function pendingStatus(
  pending?: PendingActivity,
  started = false,
): LogicalNodeData['status'] {
  if (!pending) return started ? 'running' : 'scheduled';
  if (pending.paused || String(pending.state).endsWith('PAUSED')) return 'paused';
  const state = String(pending.state ?? '');
  if (state.endsWith('CANCEL_REQUESTED') || state === '3') return 'running';
  if (state.endsWith('STARTED') || state === '2') return 'running';
  if (pending.lastFailure || pending.nextAttemptScheduleTime) return 'retrying';
  return 'scheduled';
}
export function workflowPath(
  namespace: string,
  workflowId: string,
  runId: string,
  reference?: string,
) {
  return (
    '/workflow/' +
    [namespace, workflowId, runId].map(encodeURIComponent).join('/') +
    (reference ? '?' + new URLSearchParams({ compare: reference }) : '')
  );
}
export function formatDate(value?: string) {
  return value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : '—';
}
export function formatDuration(ms?: number) {
  if (ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return Math.max(0, Math.round(ms)) + ' ms';
  if (ms < 60_000) return (ms / 1000).toFixed(1) + 's';
  return Math.floor(ms / 60_000) + 'm ' + Math.floor((ms / 1000) % 60) + 's';
}
export function decodeFields(fields?: Record<string, unknown>) {
  return Object.entries(fields ?? {}).map(
    ([key, payload]) => [key, decodePayload(payload)] as const,
  );
}
export const relationLabel: Record<string, string> = {
  reset: 'Reset',
  retry: 'Retry',
  'continue-as-new': 'Continue as new',
  cron: 'Cron',
  continued: 'Continuation',
};
