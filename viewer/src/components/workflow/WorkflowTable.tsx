import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronRight, ArrowUpRight } from 'lucide-react';
import type { WorkflowExecutionInfo } from '../../types/schema';
import { decodeFields, formatDate, workflowPath } from '../../lib/execution';
import { StatusPill } from './StatusPill';

export type GroupMode = 'workflow' | 'type' | 'queue' | 'attribute' | 'none';
interface WorkflowTableProps {
  workflows: WorkflowExecutionInfo[];
  namespace: string;
  groupBy: GroupMode;
  attribute?: string;
}
function tags(workflow: WorkflowExecutionInfo) {
  return decodeFields(workflow.searchAttributes?.indexedFields)
    .filter(
      ([key, value]) =>
        !key.startsWith('Temporal') && (typeof value === 'string' || Array.isArray(value)),
    )
    .slice(0, 3);
}
function ExecutionRow({
  workflow,
  namespace,
  duplicate = false,
  children,
}: {
  workflow: WorkflowExecutionInfo;
  namespace: string;
  duplicate?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <tr className={duplicate ? 'viewer-subrow' : ''}>
      <td className="min-w-[200px]">
        <Link
          className="viewer-workflow-link"
          to={workflowPath(namespace, workflow.execution.workflowId, workflow.execution.runId)}
        >
          {duplicate ? 'Open run' : workflow.execution.workflowId}
          <ArrowUpRight size={13} className="shrink-0" />
        </Link>
        <div className="flex gap-1 mt-1.5 items-center flex-wrap">
          <span className="font-mono text-[11px] text-slate-500" title={workflow.execution.runId}>
            {workflow.execution.runId.slice(0, 12)}…
          </span>
          {children}
        </div>
      </td>
      <td>
        <StatusPill status={workflow.status} />
      </td>
      <td>
        <span className="font-medium break-all">{workflow.type?.name ?? '—'}</span>
        {workflow.taskQueue && (
          <span className="block text-xs text-slate-500 break-all mt-1">{workflow.taskQueue}</span>
        )}
      </td>
      <td className="text-slate-600 whitespace-nowrap">{formatDate(workflow.startTime)}</td>
      <td>
        <div className="flex gap-1 flex-wrap">
          {tags(workflow).map(([key, value]) => (
            <span className="viewer-tag" key={key} title={key + ': ' + JSON.stringify(value)}>
              {key} · {Array.isArray(value) ? value.join(', ') : String(value)}
            </span>
          ))}
        </div>
      </td>
    </tr>
  );
}
function headers() {
  return (
    <thead>
      <tr>
        <th>Workflow / Run</th>
        <th>Status</th>
        <th>Type / Queue</th>
        <th>Started</th>
        <th>Search attributes</th>
      </tr>
    </thead>
  );
}
export function WorkflowTable({ workflows, namespace, groupBy, attribute }: WorkflowTableProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  if (!workflows.length)
    return (
      <div className="viewer-panel p-12 text-center text-slate-500">
        No executions match this search.
      </div>
    );
  const groups = new Map<string, WorkflowExecutionInfo[]>();
  for (const workflow of workflows) {
    let key = 'Executions';
    if (groupBy === 'workflow') key = workflow.execution.workflowId;
    if (groupBy === 'type') key = workflow.type?.name ?? 'Unknown type';
    if (groupBy === 'queue') key = workflow.taskQueue || 'Queue unavailable';
    if (groupBy === 'attribute') {
      const value = decodeFields(workflow.searchAttributes?.indexedFields).find(
        ([name]) => name === attribute,
      )?.[1];
      key =
        value === undefined
          ? 'Unassigned'
          : Array.isArray(value)
            ? [...value].sort().join(', ')
            : typeof value === 'object'
              ? JSON.stringify(value)
              : String(value);
    }
    groups.set(key, [...(groups.get(key) ?? []), workflow]);
  }
  if (groupBy === 'workflow') {
    return (
      <div className="viewer-panel overflow-x-auto">
        <table className="viewer-table">
          {headers()}
          <tbody>
            {[...groups.entries()].map(([id, records]) => {
              const sorted = [...records].sort(
                (a, b) => Date.parse(b.startTime) - Date.parse(a.startTime),
              );
              const first = sorted[0];
              const open = expanded.has(id),
                Icon = open ? ChevronDown : ChevronRight;
              return (
                <Fragment key={id}>
                  <ExecutionRow workflow={first} namespace={namespace}>
                    {sorted.length > 1 && (
                      <button
                        className="viewer-run-count"
                        aria-expanded={open}
                        onClick={() =>
                          setExpanded((previous) => {
                            const next = new Set(previous);
                            if (open) next.delete(id);
                            else next.add(id);
                            return next;
                          })
                        }
                      >
                        <Icon size={12} />
                        {sorted.length} runs
                      </button>
                    )}
                  </ExecutionRow>
                  {open &&
                    sorted
                      .slice(1)
                      .map((record) => (
                        <ExecutionRow
                          key={record.execution.runId}
                          workflow={record}
                          namespace={namespace}
                          duplicate
                        />
                      ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {[...groups.entries()].map(([key, records]) => (
        <section className="viewer-panel overflow-x-auto" key={key}>
          {groupBy !== 'none' && (
            <div className="viewer-group-heading">
              <strong>{key}</strong>
              <span>{records.length} runs</span>
            </div>
          )}
          <table className="viewer-table">
            {headers()}
            <tbody>
              {records.map((record) => (
                <ExecutionRow
                  key={record.execution.runId}
                  workflow={record}
                  namespace={namespace}
                />
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
