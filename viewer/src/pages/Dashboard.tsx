import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  RefreshCw,
  ChevronRight,
  ChevronLeft,
  Layers3,
  Activity,
  CheckCircle2,
  CircleAlert,
  Play,
} from 'lucide-react';
import { searchWorkflows, viewerConfig } from '../api/client';
import { SearchBar } from '../components/workflow/SearchBar';
import { WorkflowTable, type GroupMode } from '../components/workflow/WorkflowTable';
import { statusLabel } from '../lib/execution';

export default function Dashboard() {
  const [searchParams, setSearchParams] = useState({
    query: "WorkflowId STARTS_WITH 'mailbox-'",
    namespace: viewerConfig.namespace,
  });
  const [pages, setPages] = useState<string[]>(['']);
  const [groupBy, setGroupBy] = useState<GroupMode>('workflow');
  const [attribute, setAttribute] = useState('');
  const query = useQuery({
    queryKey: ['workflows', searchParams, pages.at(-1)],
    queryFn: ({ signal }) =>
      searchWorkflows(searchParams.query, searchParams.namespace, pages.at(-1), signal),
    refetchInterval: 5000,
    retry: false,
  });
  const records = query.data?.executions ?? [];
  const attributes = [
    ...new Set(
      records
        .flatMap((record) => Object.keys(record.searchAttributes?.indexedFields ?? {}))
        .filter((key) => !key.startsWith('Temporal')),
    ),
  ].sort();
  const groupedAttribute = attribute || attributes[0] || '';
  const counts = [
    {
      label: 'Workflows on page',
      count: new Set(records.map((r) => r.execution.workflowId)).size,
      icon: Layers3,
      color: 'slate',
    },
    {
      label: 'Running',
      count: records.filter((r) => statusLabel(r.status) === 'RUNNING').length,
      icon: Activity,
      color: 'blue',
    },
    {
      label: 'Completed',
      count: records.filter((r) => statusLabel(r.status) === 'COMPLETED').length,
      icon: CheckCircle2,
      color: 'green',
    },
    {
      label: 'Failed / timed out',
      count: records.filter((r) => ['FAILED', 'TIMED_OUT'].includes(statusLabel(r.status))).length,
      icon: CircleAlert,
      color: 'red',
    },
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap justify-between items-end gap-3">
        <div>
          <h1 className="viewer-title">Workflow executions</h1>
          <p className="viewer-subtitle">
            Inspect workflow runs, track active work, and recover failures.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="viewer-live-indicator">
            <i /> Live list · 5s refresh
          </span>
          {viewerConfig.startWorkflowEnabled && (
            <Link to="/start" className="viewer-button viewer-button-primary">
              <Play size={14} /> Start workflow
            </Link>
          )}
        </div>
      </div>
      <SearchBar
        initialNamespace={viewerConfig.namespace}
        initialQuery={searchParams.query}
        onSearch={(q, namespace) => {
          setPages(['']);
          setSearchParams({ query: q, namespace });
          if (
            q === searchParams.query &&
            namespace === searchParams.namespace &&
            pages.length === 1
          )
            void query.refetch();
        }}
      />
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {counts.map(({ label, count, icon: Icon, color }) => (
          <div className="viewer-panel viewer-metric" key={label}>
            <div className={'viewer-metric-icon metric-' + color}>
              <Icon size={19} />
            </div>
            <div>
              <div className="text-xs font-medium text-slate-500">{label}</div>
              <div className="text-2xl font-semibold tabular-nums leading-tight">{count}</div>
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-base font-semibold">Executions</h2>
          <p className="text-xs text-slate-500">
            {records.length} runs on this page · choose a run to open its graph and related runs
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex gap-2 items-center text-sm text-slate-600">
            Group by
            <select
              className="viewer-select"
              value={groupBy}
              aria-label="Group by"
              onChange={(e) => setGroupBy(e.target.value as GroupMode)}
            >
              <option value="workflow">Workflow ID</option>
              <option value="type">Workflow type</option>
              <option value="queue">Task queue</option>
              <option value="attribute">Search attribute</option>
              <option value="none">None</option>
            </select>
          </label>
          {groupBy === 'attribute' && (
            <select
              className="viewer-select"
              aria-label="Group by search attribute"
              value={groupedAttribute}
              onChange={(e) => setAttribute(e.target.value)}
            >
              {!attributes.length && <option value="">No attributes on page</option>}
              {[...new Set([groupedAttribute, ...attributes].filter(Boolean))].map((name) => (
                <option value={name} key={name}>
                  {name}
                </option>
              ))}
            </select>
          )}
          <button
            className="viewer-button"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw size={14} className={query.isFetching ? 'execution-spinner' : ''} />
            Refresh
          </button>
        </div>
      </div>
      {query.isLoading && (
        <div className="viewer-panel p-10 text-center text-slate-500">Loading executions…</div>
      )}
      {query.error && (
        <div role="alert" className="viewer-error">
          {query.error.message}
        </div>
      )}
      {query.data && (
        <WorkflowTable
          workflows={records}
          namespace={searchParams.namespace}
          groupBy={groupBy}
          attribute={groupedAttribute}
        />
      )}
      <div className="flex items-center gap-2 justify-end">
        <span className="text-xs text-slate-500">Page {pages.length}</span>
        <button
          className="viewer-button"
          disabled={pages.length === 1}
          onClick={() => setPages((previous) => previous.slice(0, -1))}
        >
          <ChevronLeft size={14} />
          Previous
        </button>
        <button
          className="viewer-button"
          disabled={!query.data?.nextPageToken}
          onClick={() => setPages((previous) => [...previous, query.data!.nextPageToken!])}
        >
          Next
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
