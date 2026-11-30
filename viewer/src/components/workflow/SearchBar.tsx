import { useState } from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';
import { visibilityLiteral } from '../../../history.mjs';

interface SearchBarProps {
  initialNamespace?: string;
  initialQuery?: string;
  onSearch: (query: string, namespace: string) => void;
}

export function SearchBar({
  onSearch,
  initialNamespace = 'default',
  initialQuery = '',
}: SearchBarProps) {
  const [query, setQuery] = useState(initialQuery);
  const [namespace, setNamespace] = useState(initialNamespace);
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [queue, setQueue] = useState('');
  const [advanced, setAdvanced] = useState(false);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const filters = [
      status && 'ExecutionStatus = ' + visibilityLiteral(status),
      type.trim() && 'WorkflowType = ' + visibilityLiteral(type.trim()),
      queue.trim() && 'TaskQueue = ' + visibilityLiteral(queue.trim()),
    ].filter(Boolean);
    const raw = query.trim();
    // A raw List Filter can contain ORDER BY. Combine structured filters only
    // when there is no ordering clause, so that raw Temporal syntax stays intact.
    const composed = filters.length
      ? [raw && '(' + raw + ')', ...filters].filter(Boolean).join(' AND ')
      : raw;
    onSearch(composed, namespace.trim() || initialNamespace);
  }
  return (
    <form onSubmit={submit} className="viewer-panel p-4 flex flex-col gap-3">
      <div className="flex items-center flex-wrap gap-3">
        <label className="viewer-field flex-1 min-w-[220px]">
          <span>Workflow type</span>
          <input
            value={type}
            onChange={(e) => setType(e.target.value)}
            placeholder="All workflow types"
          />
        </label>
        <label className="viewer-field flex-1 min-w-[170px]">
          <span>Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            {[
              'Running',
              'Completed',
              'Failed',
              'Canceled',
              'Terminated',
              'ContinuedAsNew',
              'TimedOut',
              'Paused',
            ].map((item) => (
              <option key={item} value={item}>
                {item.replace(/([a-z])([A-Z])/g, '$1 $2')}
              </option>
            ))}
          </select>
        </label>
        <label className="viewer-field flex-1 min-w-[170px]">
          <span>Task queue</span>
          <input
            value={queue}
            onChange={(e) => setQueue(e.target.value)}
            placeholder="All task queues"
          />
        </label>
        <label className="viewer-field min-w-[140px]">
          <span>Namespace</span>
          <input
            value={namespace}
            onChange={(e) => setNamespace(e.target.value)}
            placeholder="Namespace"
          />
        </label>
        <div className="self-end flex gap-2">
          <button
            type="button"
            className="viewer-button"
            aria-expanded={advanced}
            onClick={() => setAdvanced(!advanced)}
          >
            <SlidersHorizontal size={15} />
            Query
          </button>
          <button type="submit" className="viewer-button viewer-button-primary">
            <Search size={15} />
            Search
          </button>
        </div>
      </div>
      {advanced && (
        <label className="viewer-field">
          <span>List filter</span>
          <input
            className="font-mono"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="WorkflowId = '…' or a registered Search Attribute"
          />
          <span className="text-xs text-slate-500">
            Use Temporal's List Filter syntax. Clear this field to include all workflow IDs. Clear
            the structured filters when using ORDER BY here.
          </span>
        </label>
      )}
      {!advanced && query && (
        <div className="text-xs text-slate-500 flex items-center gap-2">
          <span className="font-mono truncate" title={query}>
            {query}
          </span>
          <button type="button" className="underline" onClick={() => setQuery('')}>
            Clear query
          </button>
        </div>
      )}
    </form>
  );
}
