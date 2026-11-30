import { Link } from 'react-router-dom';
import {
  GitBranch,
  GitFork,
  ArrowRight,
  RotateCw,
  GitCompareArrows,
  RefreshCw,
} from 'lucide-react';
import { StatusPill } from './StatusPill';
import { formatDate, relationLabel, workflowPath } from '../../lib/execution';
import type { WorkflowRun } from '../../types/schema';

interface RunNavigatorProps {
  runs: WorkflowRun[];
  namespace: string;
  workflowId: string;
  selectedRunId: string;
  latestRunId?: string;
  loading?: boolean;
  error?: string;
  hasMore?: boolean;
  onLoadMore: () => void;
  onRefresh: () => void;
}

export function RunNavigator({
  runs,
  namespace,
  workflowId,
  selectedRunId,
  latestRunId,
  loading,
  error,
  hasMore,
  onLoadMore,
  onRefresh,
}: RunNavigatorProps) {
  const indexed = new Map(runs.map((run) => [run.info.execution.runId, run]));
  const sorted = [...runs].sort(
    (a, b) => Date.parse(a.info.startTime) - Date.parse(b.info.startTime),
  );
  const ordered: WorkflowRun[] = [];
  const seen = new Set<string>();
  // A reset can reuse an earlier branch. Order verified parents before their children.
  function visit(run: WorkflowRun) {
    const id = run.info.execution.runId;
    if (seen.has(id)) return;
    seen.add(id);
    const parent = run.relation?.sourceRunId;
    if (parent && indexed.has(parent)) visit(indexed.get(parent)!);
    ordered.push(run);
  }
  sorted.forEach(visit);
  return (
    <section className="viewer-panel">
      <div className="viewer-section-heading">
        <div className="flex gap-2 items-center">
          <GitBranch size={17} className="text-slate-500" />
          <h2 className="font-semibold text-sm">Run history</h2>
          <span className="viewer-tag">{runs.length} loaded</span>
        </div>
        <div className="flex items-center gap-2">
          {loading && <span className="text-xs text-slate-500">Loading…</span>}
          <button
            className="viewer-button viewer-button-small"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh run history"
          >
            <RefreshCw size={13} className={loading ? 'execution-spinner' : ''} />
          </button>
          {hasMore && (
            <button
              className="viewer-button viewer-button-small"
              onClick={onLoadMore}
              disabled={loading}
            >
              Load older runs
            </button>
          )}
        </div>
      </div>
      {error && (
        <div className="text-sm text-amber-800 px-4 py-3">
          Run history could not be refreshed. {error}
        </div>
      )}
      <div className="viewer-run-strip">
        {ordered.map((run) => {
          const id = run.info.execution.runId;
          const current = id === selectedRunId;
          const relation = run.relation;
          const parent = relation?.sourceRunId;
          const Icon = relation?.kind === 'reset' ? RotateCw : relation ? GitFork : GitBranch;
          return (
            <article
              key={id}
              className={'viewer-run-card' + (current ? ' viewer-run-selected' : '')}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium text-xs text-slate-600">
                  <Icon size={14} />
                  {relation
                    ? relationLabel[relation.kind]
                    : run.historyAvailable
                      ? run.firstRunId === id
                        ? 'Original run'
                        : 'Run'
                      : 'History unavailable'}
                </span>
                {id === latestRunId && <span className="viewer-current-label">Current</span>}
              </div>
              <Link
                to={workflowPath(namespace, workflowId, id)}
                aria-current={current ? 'page' : undefined}
                className="viewer-run-link"
                title={id}
              >
                <span className="font-mono">{id.slice(0, 13)}…</span>
                <ArrowRight size={14} />
              </Link>
              <StatusPill status={run.info.status} />
              <span className="text-[11px] text-slate-500">{formatDate(run.info.startTime)}</span>
              {relation && (
                <div className="viewer-parent-line">
                  {parent ? (
                    <>
                      <span>From </span>
                      <Link title={parent} to={workflowPath(namespace, workflowId, parent)}>
                        {parent.slice(0, 10)}…
                      </Link>
                    </>
                  ) : (
                    <span>Source run unavailable</span>
                  )}
                  {relation.resetEventId && <span> · event {relation.resetEventId}</span>}
                </div>
              )}
              {parent && parent !== id && (
                <Link
                  className="viewer-text-button"
                  to={workflowPath(namespace, workflowId, id, parent)}
                >
                  <GitCompareArrows size={13} />
                  Compare with source
                </Link>
              )}
            </article>
          );
        })}
        {!ordered.length && !loading && (
          <span className="text-sm text-slate-500 px-2 py-3">No related runs available.</span>
        )}
      </div>
    </section>
  );
}
