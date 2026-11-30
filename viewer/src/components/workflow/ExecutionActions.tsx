import { useState } from 'react';
import { viewerConfig } from '../../api/client';
import * as Dialog from '@radix-ui/react-dialog';
import { X, RotateCcw, OctagonX, PauseCircle, PlayCircle, AlertTriangle } from 'lucide-react';
import type { ActionRequest, ExecutionAction, ResetPoint } from '../../types/schema';

export type ActionContext = Pick<ActionRequest, 'action' | 'activityId'>;
const titles: Record<ExecutionAction, string> = {
  reset: 'Reset workflow',
  cancel: 'Cancel workflow',
  terminate: 'Terminate workflow',
  'pause-activity': 'Pause activity',
  'unpause-activity': 'Unpause activity',
  'reset-activity': 'Reset activity',
};
const consequences: Record<ExecutionAction, string> = {
  reset:
    'Temporal creates a new run from the selected Workflow Task. The current run, if still executing, is terminated. Successful work before the reset point is retained. Work after it can execute again, including external side effects.',
  cancel:
    'Temporal requests cooperative cancellation of the selected run. The workflow handles cancellation according to its code.',
  terminate:
    'Temporal closes the selected run immediately. Application cleanup and compensation may be skipped.',
  'pause-activity':
    'Pauses future attempts of this pending activity. An attempt already executing may finish before the pause takes effect.',
  'unpause-activity':
    'Allows this pending activity to resume execution or retry according to Temporal.',
  'reset-activity':
    'Resets the attempt counter and timeouts of this pending activity. Temporal may schedule it again and unpause it.',
};

interface ActionDialogProps {
  context: ActionContext;
  workflowId: string;
  runId: string;
  points: ResetPoint[];
  latestRunId?: string;
  onClose: () => void;
  onSubmit: (reason: string, eventId?: string) => Promise<void>;
}
export function ActionDialog({
  context,
  workflowId,
  runId,
  points,
  latestRunId,
  onClose,
  onSubmit,
}: ActionDialogProps) {
  const reset = context.action === 'reset';
  const [eventId, setEventId] = useState(
    () =>
      points.find((point) => point.recommended)?.eventId ??
      points.find((point) => point.type === 'WORKFLOW_TASK_COMPLETED')?.eventId ??
      points[0]?.eventId ??
      '',
  );
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const point = points.find((entry) => entry.eventId === eventId);
  const reasonRequired = !context.action.endsWith('-activity');
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="viewer-dialog-overlay" />
        <Dialog.Content className="viewer-dialog">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-lg font-semibold">
                {titles[context.action]}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-slate-500 break-all">
                {workflowId}
                <br />
                Run <span className="font-mono">{runId}</span>
                {context.activityId && (
                  <>
                    <br />
                    Activity {context.activityId}
                  </>
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close
              disabled={busy}
              className="viewer-button viewer-button-small"
              aria-label="Close action"
            >
              <X size={17} />
            </Dialog.Close>
          </div>
          <form
            className="flex flex-col gap-4 mt-5"
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              setError('');
              try {
                await onSubmit(reason.trim(), reset ? eventId : undefined);
              } catch (failure) {
                setError(failure instanceof Error ? failure.message : String(failure));
                setBusy(false);
              }
            }}
          >
            {reset && (
              <label className="viewer-field">
                <span>Reset point</span>
                <select required value={eventId} onChange={(e) => setEventId(e.target.value)}>
                  {!points.length && <option value="">No reset points available</option>}
                  {points.map((option) => (
                    <option key={option.eventId} value={option.eventId}>
                      #{option.eventId} ·{' '}
                      {option.activities.length
                        ? 'Before ' + option.activities.join(', ')
                        : option.type.replace('WORKFLOW_TASK_', '').replaceAll('_', ' ')}
                      {option.recommended ? ' (suggested)' : ''}
                    </option>
                  ))}
                </select>
                {point && (
                  <span className="text-xs text-slate-500">
                    Workflow Task event #{point.eventId} · {point.type.replaceAll('_', ' ')}
                    {point.recommended ? ' · associated with the failed activity' : ''}
                  </span>
                )}
              </label>
            )}
            {context.action !== 'reset-activity' && (
              <label className="viewer-field">
                <span>Reason {reasonRequired ? '' : '(optional)'}</span>
                <textarea
                  required={reasonRequired}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  rows={3}
                  placeholder="Describe why this action is needed"
                />
              </label>
            )}
            {reset && latestRunId && latestRunId !== runId && (
              <div className="viewer-warning">
                You selected an earlier run. Reset may terminate current run{' '}
                <span className="font-mono break-all">{latestRunId}</span>.
              </div>
            )}
            <div className="viewer-warning flex gap-2">
              <AlertTriangle size={17} className="shrink-0" />
              <p>{consequences[context.action]}</p>
            </div>
            {error && (
              <div className="viewer-error" role="alert">
                {error}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={onClose} className="viewer-button">
                Back
              </button>
              <button
                type="submit"
                disabled={busy || (reset && !eventId) || (reasonRequired && !reason.trim())}
                className={`viewer-button ${['terminate', 'reset', 'reset-activity'].includes(context.action) ? 'viewer-button-danger' : 'viewer-button-primary'}`}
              >
                {busy ? 'Submitting…' : titles[context.action]}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function ActivityControls({
  activityId,
  paused,
  onAction,
}: {
  activityId: string;
  paused?: boolean;
  onAction: (context: ActionContext) => void;
}) {
  const pauseAction = paused ? 'unpause-activity' : 'pause-activity';
  return (
    <div className="flex flex-wrap gap-2">
      {viewerConfig.allowedActions.includes(pauseAction) && (
        <button
          className="viewer-button viewer-button-small"
          onClick={() => onAction({ action: pauseAction, activityId })}
        >
          {paused ? <PlayCircle size={14} /> : <PauseCircle size={14} />}{' '}
          {paused ? 'Unpause' : 'Pause'}
        </button>
      )}
      {viewerConfig.allowedActions.includes('reset-activity') && (
        <button
          className="viewer-button viewer-button-small"
          onClick={() => onAction({ action: 'reset-activity', activityId })}
        >
          <RotateCcw size={14} />
          Reset activity
        </button>
      )}
    </div>
  );
}
export function WorkflowControls({
  active,
  canReset,
  onAction,
}: {
  active: boolean;
  canReset: boolean;
  onAction: (context: ActionContext) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {viewerConfig.allowedActions.includes('reset') && (
        <button
          className="viewer-button viewer-button-primary"
          disabled={!canReset}
          onClick={() => onAction({ action: 'reset' })}
        >
          <RotateCcw size={15} />
          Reset
        </button>
      )}
      {active && viewerConfig.allowedActions.includes('cancel') && (
        <button className="viewer-button" onClick={() => onAction({ action: 'cancel' })}>
          Cancel
        </button>
      )}
      {active && viewerConfig.allowedActions.includes('terminate') && (
        <button
          className="viewer-button viewer-button-outline-danger"
          onClick={() => onAction({ action: 'terminate' })}
        >
          <OctagonX size={15} />
          Terminate
        </button>
      )}
    </div>
  );
}
