import type { WorkflowSnapshot } from '../../types/schema';
import { decodeFields, executionInfo, formatDate, formatDuration } from '../../lib/execution';
import { inspectPayloads } from '../../lib/payloads';

export function JsonValue({ value, empty }: { value: unknown; empty: string }) {
  return (
    <pre className="viewer-json">
      {value === undefined ? empty : JSON.stringify(value, null, 2)}
    </pre>
  );
}

export function MetadataPanel({ snapshot }: { snapshot?: WorkflowSnapshot }) {
  const info = executionInfo(snapshot);
  const start = snapshot?.events.find((event) =>
    event.eventType.endsWith('WORKFLOW_EXECUTION_STARTED'),
  );
  const finish = snapshot?.events.find((event) =>
    /WORKFLOW_EXECUTION_(COMPLETED|FAILED|CANCELED|TERMINATED|TIMED_OUT|CONTINUED_AS_NEW)$/.test(
      event.eventType,
    ),
  );
  const data = inspectPayloads([start, finish].filter(Boolean));
  const rows = [
    ['Workflow type', info?.type?.name],
    [
      'Task queue',
      info?.taskQueue ?? start?.workflowExecutionStartedEventAttributes?.taskQueue?.name,
    ],
    ['Started', formatDate(info?.startTime)],
    ['Closed', formatDate(info?.closeTime)],
    [
      'Duration',
      info?.startTime
        ? formatDuration(
            Date.parse(info.closeTime ?? new Date().toISOString()) - Date.parse(info.startTime),
          )
        : '—',
    ],
    ['History length', info?.historyLength ?? snapshot?.events.length],
    ['Parent workflow', info?.parentExecution?.workflowId],
    ['Parent run', info?.parentExecution?.runId],
  ];
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="viewer-panel p-5">
        <h2 className="font-semibold mb-3">Execution</h2>
        <dl className="viewer-definition">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="viewer-panel p-5 flex flex-col gap-4">
        <div>
          <h2 className="font-semibold">Search attributes</h2>
          <p className="text-xs text-slate-500 mt-1">
            Indexed Temporal metadata, usable in the execution search.
          </p>
        </div>
        <Fields entries={decodeFields(info?.searchAttributes?.indexedFields)} />
        <div>
          <h2 className="font-semibold">Memo</h2>
          <p className="text-xs text-slate-500 mt-1">Additional workflow metadata.</p>
        </div>
        <Fields entries={decodeFields(info?.memo?.fields)} />
      </section>
      <section className="viewer-panel p-5">
        <h2 className="font-semibold mb-3">Workflow input</h2>
        <JsonValue value={data.input} empty="No input payload." />
      </section>
      <section className="viewer-panel p-5">
        <h2 className="font-semibold mb-3">Workflow output / failure</h2>
        <JsonValue value={data.failure ?? data.output} empty="No recorded result." />
      </section>
    </div>
  );
}
function Fields({ entries }: { entries: ReadonlyArray<readonly [string, unknown]> }) {
  return entries.length ? (
    <dl className="viewer-definition">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd className="font-mono text-xs">
            {typeof value === 'string' ? value : JSON.stringify(value)}
          </dd>
        </div>
      ))}
    </dl>
  ) : (
    <p className="text-sm text-slate-400">No fields recorded.</p>
  );
}
