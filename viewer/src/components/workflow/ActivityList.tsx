import type { Node } from 'reactflow';
import type { LogicalNodeData } from './WorkflowNode';
import { stepPresentation } from './WorkflowNode';
import { formatDuration, formatDate } from '../../lib/execution';
import { ActivityControls, type ActionContext } from './ExecutionActions';

export function ActivityList({
  nodes,
  writeActions,
  onSelect,
  onAction,
}: {
  nodes: Node<LogicalNodeData>[];
  writeActions: boolean;
  onSelect: (node: Node<LogicalNodeData>) => void;
  onAction: (context: ActionContext) => void;
}) {
  const activities = nodes.filter((node) => node.data.type === 'activity');
  return (
    <section className="viewer-panel overflow-x-auto">
      <div className="viewer-section-heading">
        <div>
          <h2 className="font-semibold">Activity executions</h2>
          <p className="text-xs text-slate-500">
            {activities.length} scheduled ·{' '}
            {activities.filter((node) => node.data.pendingActivity).length} pending
          </p>
        </div>
      </div>
      <table className="viewer-table">
        <thead>
          <tr>
            <th>Activity / ID</th>
            <th>Status</th>
            <th>Attempt</th>
            <th>Task queue</th>
            <th>Started</th>
            <th>Queue wait</th>
            <th>Execution time</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {activities.map((node) => {
            const data = node.data,
              pending = data.pendingActivity;
            const presentation = stepPresentation[data.status],
              Icon = presentation.icon;
            return (
              <tr key={node.id}>
                <td>
                  <button className="viewer-workflow-link text-left" onClick={() => onSelect(node)}>
                    {data.label}
                  </button>
                  <div className="font-mono text-[11px] text-slate-500">ID {data.id}</div>
                  {data.reused && (
                    <span className="viewer-tag viewer-tag-green">Reused result</span>
                  )}
                </td>
                <td>
                  <span
                    className={
                      'inline-flex items-center gap-1.5 whitespace-nowrap text-xs rounded-full px-2 py-1 border ' +
                      presentation.classes
                    }
                  >
                    <Icon
                      size={14}
                      className={
                        ['running', 'waiting', 'retrying'].includes(data.status)
                          ? 'execution-spinner'
                          : ''
                      }
                    />
                    {presentation.label}
                  </span>
                </td>
                <td className="tabular-nums">
                  {data.attempt ?? '—'}
                  {pending?.maximumAttempts ? '/' + pending.maximumAttempts : ''}
                </td>
                <td className="break-all text-xs">{data.queueName ?? '—'}</td>
                <td className="whitespace-nowrap text-xs text-slate-600">
                  {formatDate(data.startTime)}
                </td>
                <td className="whitespace-nowrap text-xs">{formatDuration(data.queueWait)}</td>
                <td className="whitespace-nowrap text-xs">
                  {formatDuration(
                    data.duration ??
                      (pending && data.startTime
                        ? Date.now() - Date.parse(data.startTime)
                        : undefined),
                  )}
                </td>
                <td>
                  {writeActions && pending ? (
                    <ActivityControls
                      activityId={pending.activityId}
                      paused={pending.paused}
                      onAction={onAction}
                    />
                  ) : (
                    <button
                      className="viewer-button viewer-button-small"
                      onClick={() => onSelect(node)}
                    >
                      Inspect
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!activities.length && (
        <p className="p-8 text-sm text-center text-slate-500">
          No activities have been scheduled yet.
        </p>
      )}
      <div className="border-t p-3 text-xs text-slate-500">
        Queue wait measures scheduling to pickup. Execution time covers the displayed attempt after
        pickup. Queue wait is unavailable until pickup and when history lacks the retry’s schedule
        time.
      </div>
    </section>
  );
}
