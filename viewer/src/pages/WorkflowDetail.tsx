import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { MailboxBatchSignals } from '../../../src/mailbox/application/contracts/index';
import {
  ArrowLeft,
  GitCompareArrows,
  GitFork,
  Activity,
  List,
  FileJson,
  RefreshCw,
  Pause,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { executeAction, getRunList, getWorkflowSnapshot, viewerConfig } from '../api/client';
import { buildFixedGraph, executionType } from '../lib/fixed-graph';
import { transformEventsToGraph } from '../lib/graph-transformer';
import { liveInterval, workflowStatus } from '../lib/live';
import { inspectPayloads } from '../lib/payloads';
import { executionInfo, formatDate, formatDuration, workflowPath } from '../lib/execution';
import { resetPoints, runLineage } from '../../history.mjs';
import { WorkflowGraph } from '../components/workflow/WorkflowGraph';
import { StatusPill } from '../components/workflow/StatusPill';
import { RunNavigator } from '../components/workflow/RunNavigator';
import { ActivityList } from '../components/workflow/ActivityList';
import {
  ActionDialog,
  ActivityControls,
  WorkflowControls,
  type ActionContext,
} from '../components/workflow/ExecutionActions';
import { JsonValue, MetadataPanel } from '../components/workflow/MetadataPanel';
import { stepPresentation, type LogicalNodeData } from '../components/workflow/WorkflowNode';
import type { WorkflowRun } from '../types/schema';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '../components/ui/sheet';

type ViewMode = 'graph' | 'compare' | 'activities' | 'trace' | 'history' | 'metadata';
const tabs = [
  { id: 'graph', label: 'Workflow', icon: GitFork },
  { id: 'compare', label: 'Compare runs', icon: GitCompareArrows },
  { id: 'activities', label: 'Activities', icon: Activity },
  { id: 'trace', label: 'Execution trace', icon: GitFork },
  { id: 'history', label: 'History', icon: List },
  { id: 'metadata', label: 'Metadata', icon: FileJson },
] as const;

function PayloadDetails({ node }: { node: LogicalNodeData }) {
  const details = inspectPayloads(node.rawEvents);
  return (
    <>
      <h2 className="font-semibold">Input</h2>
      <JsonValue value={details.input} empty="No input payload for this event." />
      <h2 className="font-semibold">Output</h2>
      <JsonValue
        value={details.output}
        empty={
          ['running', 'scheduled', 'waiting', 'retrying', 'paused'].includes(node.status)
            ? 'Waiting for completion…'
            : 'No output payload.'
        }
      />
      {(details.failure || node.lastFailure) && (
        <>
          <h2 className="font-semibold">Failure / last retry failure</h2>
          <JsonValue value={details.failure ?? node.lastFailure} empty="" />
        </>
      )}
    </>
  );
}

export default function WorkflowDetail() {
  const params = useParams();
  const [searchParams] = useSearchParams();
  const workflowId = params.workflowId ?? '';
  const runId = params.runId ?? '';
  const namespace = params.namespace || viewerConfig.namespace;
  const reference = searchParams.get('compare') ?? '';
  return (
    <ExecutionDetail
      key={JSON.stringify([namespace, workflowId, runId, reference])}
      {...{ workflowId, runId, namespace, reference }}
    />
  );
}

function ExecutionDetail({
  workflowId,
  runId,
  namespace,
  reference,
}: {
  workflowId: string;
  runId: string;
  namespace: string;
  reference: string;
}) {
  const navigate = useNavigate();
  const [live, setLive] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(reference ? 'compare' : 'graph');
  const [referenceId, setReferenceId] = useState(reference);
  const [action, setAction] = useState<ActionContext | null>(null);
  const [actionMessage, setActionMessage] = useState('');
  const query = useQuery({
    queryKey: ['workflow-events', workflowId, runId, namespace],
    queryFn: ({ signal }) => getWorkflowSnapshot(workflowId, runId, namespace, signal),
    enabled: !!workflowId && !!runId,
    refetchInterval: (current) =>
      liveInterval(current.state.data, live, viewerConfig.pollIntervalMs),
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const { data, error, isLoading, dataUpdatedAt } = query;
  const active = liveInterval(data) !== false;
  const info = executionInfo(data);
  const startEvent = data?.events.find(
    (event) => event.workflowExecutionStartedEventAttributes,
  )?.workflowExecutionStartedEventAttributes;
  const parent = startEvent?.parentWorkflowExecution ?? info?.parentExecution;
  const batchEnqueue = data?.events
    .map((event) => event.signalExternalWorkflowExecutionInitiatedEventAttributes)
    .find((signal) => signal?.signalName === MailboxBatchSignals.ENQUEUE);
  const batcher = batchEnqueue?.workflowExecution;
  const lineage = useMemo(() => runLineage(data?.events ?? [], runId), [data, runId]);
  const runsQuery = useInfiniteQuery({
    queryKey: ['workflow-runs', namespace, workflowId, runId],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => getRunList(workflowId, runId, namespace, pageParam, signal),
    getNextPageParam: (last) => last.nextPageToken || undefined,
    enabled: !!info?.execution?.runId,
    refetchInterval: live && active ? 15_000 : false,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const runs = useMemo(() => {
    const all = new Map<string, WorkflowRun>();
    for (const page of runsQuery.data?.pages ?? [])
      for (const run of page.runs ?? []) all.set(run.info.execution.runId, run);
    if (info?.execution?.runId) all.set(runId, { info, ...lineage, historyAvailable: true });
    return [...all.values()];
  }, [runsQuery.data, info, lineage, runId]);
  const latestRunId = runsQuery.data?.pages[0]?.latestRunId;
  const defaultReference =
    lineage.relation?.sourceRunId ||
    runs.find((run) => run.relation?.sourceRunId === runId)?.info.execution.runId ||
    runs.find((run) => run.info.execution.runId !== runId)?.info.execution.runId ||
    '';
  const compareId = referenceId && referenceId !== runId ? referenceId : defaultReference;
  const compare = useQuery({
    queryKey: ['workflow-events', workflowId, compareId, namespace],
    queryFn: ({ signal }) => getWorkflowSnapshot(workflowId, compareId, namespace, signal),
    enabled: viewMode === 'compare' && !!compareId && compareId !== runId,
    refetchInterval: (current) =>
      viewMode === 'compare' && live
        ? liveInterval(current.state.data, true, viewerConfig.pollIntervalMs)
        : false,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const fixed = useMemo(() => buildFixedGraph(data), [data]);
  const referenceFixed = useMemo(() => buildFixedGraph(compare.data), [compare.data]);
  const aligned = !!fixed && !!referenceFixed && fixed.diagram === referenceFixed.diagram;
  const needsTrace =
    !fixed ||
    viewMode === 'trace' ||
    viewMode === 'activities' ||
    (viewMode === 'compare' && !aligned);
  const trace = useMemo(
    () =>
      needsTrace
        ? transformEventsToGraph(
            data?.events ?? [],
            data?.description.pendingActivities ?? [],
            runId,
          )
        : { nodes: [], edges: [] },
    [data, runId, needsTrace],
  );
  const referenceTrace = useMemo(
    () =>
      viewMode === 'compare' && !aligned && compare.data
        ? transformEventsToGraph(
            compare.data.events,
            compare.data.description.pendingActivities ?? [],
            compareId,
          )
        : { nodes: [], edges: [] },
    [compare.data, compareId, viewMode, aligned],
  );
  const comparisonNodes = useMemo(
    () =>
      aligned && fixed && referenceFixed
        ? fixed.nodes.map((node) => ({
            ...node,
            data: {
              ...node.data,
              referenceStatus: referenceFixed.nodes.find((other) => other.id === node.id)?.data
                .status,
            },
          }))
        : [],
    [aligned, fixed, referenceFixed],
  );
  const graph = viewMode === 'trace' || viewMode === 'activities' || !fixed ? trace : fixed;
  const selected = graph.nodes.find((node) => node.id === selectedId);
  const referenceNode =
    viewMode === 'compare' &&
    aligned &&
    selected &&
    referenceFixed?.nodes.find((node) => node.id === selected.id);
  const points = useMemo(() => resetPoints(data?.events ?? []), [data]);
  const pending = (data?.description.pendingActivities ?? []).length;
  const reused = fixed?.nodes.filter((node) => node.data.reused).length ?? 0;
  const changes = aligned
    ? comparisonNodes.filter((node) => node.data.referenceStatus !== node.data.status).length
    : 0;

  async function submitAction(reason: string, eventId?: string) {
    if (!action) return;
    const result = await executeAction({
      ...action,
      namespace,
      workflowId,
      runId,
      reason,
      eventId,
    });
    if (action.action === 'reset') {
      if (!result.runId)
        throw new Error(
          'Temporal did not return a new run ID. Refresh the run history before taking another action.',
        );
      setAction(null);
      setSelectedId(null);
      navigate(workflowPath(namespace, workflowId, result.runId, runId));
    } else {
      setAction(null);
      setActionMessage('Temporal accepted the ' + action.action.replaceAll('-', ' ') + ' request.');
      void query.refetch();
      if (info?.execution?.runId) void runsQuery.refetch();
    }
  }
  function showAction(context: ActionContext) {
    setSelectedId(null);
    setActionMessage('');
    setAction(context);
  }
  function refresh() {
    void query.refetch();
    if (info?.execution?.runId) void runsQuery.refetch();
    if (viewMode === 'compare' && compareId && compareId !== runId) void compare.refetch();
  }
  if (isLoading)
    return <div className="viewer-panel p-10 text-center text-slate-500">Loading execution…</div>;
  return (
    <div className="flex flex-col gap-4">
      <Link to="/" className="viewer-text-button self-start">
        <ArrowLeft size={16} /> Executions
      </Link>
      <section className="viewer-panel p-5">
        <div className="flex flex-wrap justify-between gap-4 items-start">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <span className="text-xs font-medium text-slate-500">
                {executionType(data) || 'Workflow'}
              </span>
              <StatusPill status={workflowStatus(data)} />
              <span className="sr-only" data-testid="workflow-status">
                {workflowStatus(data)}
              </span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight break-all">{workflowId}</h1>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
              <span>
                Namespace <strong className="font-medium text-slate-700">{namespace}</strong>
              </span>
              <span className="break-all">
                Run <span className="font-mono text-slate-700">{runId}</span>
              </span>
              {info?.taskQueue && (
                <span>
                  Queue <strong className="font-medium text-slate-700">{info.taskQueue}</strong>
                </span>
              )}
              {parent?.workflowId && parent.runId && (
                <Link
                  className="viewer-text-button"
                  to={workflowPath(
                    startEvent?.parentWorkflowNamespace || namespace,
                    parent.workflowId,
                    parent.runId,
                  )}
                >
                  <GitFork size={13} /> Open parent run
                </Link>
              )}
              {batcher?.workflowId && batcher.runId && (
                <Link
                  className="viewer-text-button"
                  to={workflowPath(
                    batchEnqueue.namespace || namespace,
                    batcher.workflowId,
                    batcher.runId,
                  )}
                >
                  <GitFork size={13} /> Open shared batcher
                </Link>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="viewer-button" onClick={() => setLive(!live)} disabled={!active}>
              {!active ? (
                'Finished · refresh stopped'
              ) : live ? (
                <>
                  <Pause size={14} />
                  Pause live
                </>
              ) : (
                <>
                  <Play size={14} />
                  Resume live
                </>
              )}
            </button>
            <button className="viewer-button" onClick={refresh} disabled={query.isFetching}>
              <RefreshCw size={14} className={query.isFetching ? 'execution-spinner' : ''} />
              Refresh
            </button>
            {viewerConfig.writeActions ? (
              <WorkflowControls
                active={['RUNNING', 'PAUSED'].includes(workflowStatus(data))}
                canReset={!!points.length}
                onAction={showAction}
              />
            ) : (
              <span className="viewer-access-badge">
                <ShieldCheck size={14} />
                Read only
              </span>
            )}
          </div>
        </div>
        <div className="mt-4 pt-3 border-t flex flex-wrap justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-2" role="status">
            {active && live ? (
              <span className="viewer-live-indicator">
                <i />
                Live · refreshes every 2 seconds
              </span>
            ) : active ? (
              'Live refresh paused'
            ) : (
              'Execution closed'
            )}{' '}
            <span>
              · Last updated{' '}
              {dataUpdatedAt ? new Date(dataUpdatedAt).toLocaleTimeString() : 'never'}
            </span>
          </div>
          <div className="flex gap-3">
            <span>
              {pending} pending {pending === 1 ? 'activity' : 'activities'}
            </span>
            {reused > 0 && (
              <span className="font-medium text-green-700">{reused} reused steps</span>
            )}
            <span>{data?.events.length ?? 0} events</span>
          </div>
        </div>
      </section>
      {error && (
        <div role="alert" className="viewer-error">
          Refresh failed: {error.message}.{' '}
          {data ? 'Showing the last successful snapshot.' : 'Check the Temporal UI connection.'}
        </div>
      )}
      {actionMessage && (
        <div role="status" className="viewer-success">
          {actionMessage}
        </div>
      )}
      <div className="viewer-execution-workspace">
        <RunNavigator
          runs={runs}
          {...{ namespace, workflowId, selectedRunId: runId, latestRunId }}
          loading={runsQuery.isFetching && !!info?.execution?.runId}
          error={runsQuery.error?.message}
          hasMore={runsQuery.hasNextPage}
          onLoadMore={() => void runsQuery.fetchNextPage()}
          onRefresh={() => void runsQuery.refetch()}
        />
        <div className="min-w-0 flex flex-col gap-3">
          <div className="viewer-tabbar" role="tablist" aria-label="Execution view">
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                role="tab"
                aria-selected={viewMode === id}
                onClick={() => {
                  setSelectedId(null);
                  setViewMode(id);
                }}
                className={viewMode === id ? 'viewer-tab viewer-tab-active' : 'viewer-tab'}
              >
                <Icon size={15} />
                {label}
              </button>
            ))}
          </div>
          {viewMode === 'metadata' ? (
            <MetadataPanel snapshot={data} />
          ) : viewMode === 'activities' ? (
            <ActivityList
              nodes={trace.nodes}
              writeActions={viewerConfig.writeActions}
              onSelect={(node) => setSelectedId(node.id)}
              onAction={showAction}
            />
          ) : viewMode === 'history' ? (
            <section className="viewer-panel overflow-auto max-h-[760px]">
              <div className="viewer-section-heading">
                <h2 className="font-semibold">Event history</h2>
                <span className="text-xs text-slate-500">{data?.events.length ?? 0} events</span>
              </div>
              {data?.events.map((event) => (
                <details key={event.eventId} className="border-b px-4 py-3 text-sm last:border-b-0">
                  <summary className="cursor-pointer flex-wrap break-all font-mono text-xs">
                    <span className="text-slate-400">#{event.eventId}</span> ·{' '}
                    {event.eventType.replace('EVENT_TYPE_', '')} · {formatDate(event.eventTime)}
                  </summary>
                  <div className="mt-3">
                    <JsonValue value={event} empty="" />
                  </div>
                </details>
              ))}
            </section>
          ) : viewMode === 'compare' ? (
            <div className="flex flex-col gap-4">
              <div className="viewer-panel p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-semibold">Compare runs</h2>
                  {compare.data && (
                    <div className="flex items-center flex-wrap gap-2 my-2 text-xs text-slate-500">
                      <span>Reference</span>
                      <StatusPill status={workflowStatus(compare.data)} />
                      <span className="text-slate-400">→</span>
                      <span>Selected</span>
                      <StatusPill status={workflowStatus(data)} />
                    </div>
                  )}
                  <p className="text-xs text-slate-500">
                    Each matching step shows the selected status and the reference status.
                  </p>
                </div>
                <label className="viewer-field min-w-[240px]">
                  <span>Reference run</span>
                  <select
                    value={compareId}
                    onChange={(e) => {
                      setReferenceId(e.target.value);
                      setSelectedId(null);
                    }}
                    disabled={!compareId}
                  >
                    {!compareId && <option value="">No other runs available</option>}
                    {[
                      ...new Set(
                        [compareId, ...runs.map((run) => run.info.execution.runId)].filter(
                          (id) => id && id !== runId,
                        ),
                      ),
                    ].map((id) => (
                      <option key={id} value={id}>
                        {id}
                        {id === lineage.relation?.sourceRunId ? ' (source run)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {!compareId ? (
                <div className="viewer-panel p-10 text-center text-slate-500">
                  Choose another run after a reset, retry, or continuation to compare recorded
                  results.
                </div>
              ) : compare.isLoading ? (
                <div className="viewer-panel p-10 text-center text-slate-500">
                  Loading reference run…
                </div>
              ) : compare.error ? (
                <div className="viewer-error" role="alert">
                  Reference run unavailable: {compare.error.message}
                </div>
              ) : (
                compare.data && (
                  <>
                    {aligned && fixed ? (
                      <section className="viewer-panel p-4 flex flex-col gap-3">
                        <div className="flex flex-wrap gap-3 items-center">
                          <span className="viewer-tag viewer-tag-green">
                            {reused} reused steps in selected run
                          </span>
                          <span className="viewer-tag">{changes} status changes</span>
                          <span className="text-xs text-slate-500">
                            Select a node for both runs' inputs, outputs and failures.
                          </span>
                        </div>
                        <WorkflowGraph
                          key={`compare-${runId}-${compareId}`}
                          nodes={comparisonNodes}
                          edges={fixed.edges}
                          onNodeClick={(_, node) => setSelectedId(node.id)}
                        />
                      </section>
                    ) : (
                      <section className="viewer-panel p-4">
                        <div className="mb-3 text-sm text-slate-600">
                          A shared fixed diagram is unavailable for these runs. Each observed
                          execution trace is shown independently.
                        </div>
                        <div className="grid gap-3 xl:grid-cols-2">
                          <div>
                            <h3 className="text-sm font-medium mb-2">Reference run</h3>
                            <WorkflowGraph
                              key={compareId}
                              nodes={referenceTrace.nodes}
                              edges={referenceTrace.edges}
                              onNodeClick={() =>
                                navigate(workflowPath(namespace, workflowId, compareId))
                              }
                            />
                          </div>
                          <div>
                            <h3 className="text-sm font-medium mb-2">Selected run</h3>
                            <WorkflowGraph
                              key={runId}
                              nodes={trace.nodes}
                              edges={trace.edges}
                              onNodeClick={(_, node) => {
                                setViewMode('trace');
                                setSelectedId(node.id);
                              }}
                            />
                          </div>
                        </div>
                      </section>
                    )}
                  </>
                )
              )}
            </div>
          ) : (
            <section className="viewer-panel p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-semibold">
                    {viewMode === 'graph' && fixed
                      ? fixed.diagram.title
                      : 'Observed execution trace'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {viewMode === 'graph' && fixed
                      ? 'Fixed definition v' + fixed.diagram.version
                      : 'Nodes appear as events are recorded.'}
                  </p>
                </div>
                <div className="flex gap-2 flex-wrap text-[11px] text-slate-600">
                  {(
                    [
                      'running',
                      'scheduled',
                      'waiting',
                      'retrying',
                      'completed',
                      'failed',
                      'paused',
                    ] as const
                  ).map((status) => {
                    const Item = stepPresentation[status];
                    const Icon = Item.icon;
                    return (
                      <span
                        className={`border rounded-full px-2 py-1 flex items-center gap-1 ${Item.classes}`}
                        key={status}
                      >
                        <Icon size={12} />
                        {Item.label}
                      </span>
                    );
                  })}
                  <span className="border border-dashed border-green-500 bg-green-50 text-green-800 rounded-full px-2 py-1">
                    Reused
                  </span>
                </div>
              </div>
              {viewMode === 'graph' && !fixed && (
                <div role="note" className="text-sm text-amber-800">
                  No fixed definition is registered for this workflow type. Showing its execution
                  trace.
                </div>
              )}
              {fixed && fixed.unmapped.length > 0 && (
                <div role="alert" className="viewer-warning text-sm">
                  Definition mismatch: unmapped activities {fixed.unmapped.join(', ')}. Inspect the
                  execution trace and update the workflow diagram.
                </div>
              )}
              <WorkflowGraph
                key={`${workflowId}-${runId}-${viewMode}`}
                nodes={graph.nodes}
                edges={graph.edges}
                onNodeClick={(_, node) => setSelectedId(node.id)}
              />
            </section>
          )}
        </div>
      </div>
      <Sheet
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      >
        <SheetContent className="w-full sm:max-w-xl overflow-auto">
          <SheetHeader className="pr-7">
            <SheetTitle>{selected?.data.label}</SheetTitle>
            <SheetDescription>
              {selected ? stepPresentation[selected.data.status].label : ''} ·{' '}
              {selected?.data.queueName || 'Workflow orchestration'}
            </SheetDescription>
          </SheetHeader>
          {selected && (
            <div className="flex flex-col gap-4 mt-5" data-testid="node-details">
              {selected.data.reused && (
                <div className="viewer-reuse" data-testid="reused-result">
                  <p className="font-semibold">Reused from previous run</p>
                  <p>
                    This recorded result was preserved at reset. The activity did not execute again
                    in this run.
                  </p>
                  {selected.data.reused.sourceRunId && (
                    <p className="break-all">
                      Source Run ID:{' '}
                      <Link
                        className="underline"
                        to={workflowPath(namespace, workflowId, selected.data.reused.sourceRunId)}
                      >
                        {selected.data.reused.sourceRunId}
                      </Link>
                    </p>
                  )}
                  <p>Reset boundary event: {selected.data.reused.resetEventId}</p>
                </div>
              )}
              {selected.data.checkCount !== undefined && (
                <p className="text-sm">
                  {selected.data.checkCount} availability checks. Input is from the latest check;
                  output is from the latest completed check. Expand raw events for all checks and
                  durable timers.
                </p>
              )}
              {selected.data.attempt !== undefined && (
                <p className="text-sm">Attempt {selected.data.attempt}</p>
              )}
              {selected.data.childWorkflow && (
                <div className="viewer-panel p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-semibold">Child workflow</h2>
                    {selected.data.childWorkflow.runId && (
                      <Link
                        className="viewer-text-button"
                        to={workflowPath(
                          selected.data.childWorkflow.namespace || namespace,
                          selected.data.childWorkflow.workflowId,
                          selected.data.childWorkflow.runId,
                        )}
                      >
                        Open child run
                      </Link>
                    )}
                  </div>
                  <dl className="viewer-definition">
                    <div>
                      <dt>Workflow ID</dt>
                      <dd>{selected.data.childWorkflow.workflowId}</dd>
                    </div>
                    <div>
                      <dt>Run ID</dt>
                      <dd>{selected.data.childWorkflow.runId || '—'}</dd>
                    </div>
                    <div>
                      <dt>Started</dt>
                      <dd>{formatDate(selected.data.startTime)}</dd>
                    </div>
                    <div>
                      <dt>Duration</dt>
                      <dd>{formatDuration(selected.data.duration)}</dd>
                    </div>
                  </dl>
                </div>
              )}
              {selected.data.pendingActivity && (
                <div className="viewer-panel p-3 flex flex-col gap-2">
                  <h2 className="font-semibold">Pending activity</h2>
                  <dl className="viewer-definition">
                    <div>
                      <dt>ID</dt>
                      <dd>{selected.data.pendingActivity.activityId}</dd>
                    </div>
                    <div>
                      <dt>Last worker</dt>
                      <dd>{selected.data.pendingActivity.lastWorkerIdentity || '—'}</dd>
                    </div>
                    <div>
                      <dt>Last heartbeat</dt>
                      <dd>{formatDate(selected.data.pendingActivity.lastHeartbeatTime)}</dd>
                    </div>
                    <div>
                      <dt>Next attempt</dt>
                      <dd>{formatDate(selected.data.pendingActivity.nextAttemptScheduleTime)}</dd>
                    </div>
                  </dl>
                  {viewerConfig.writeActions && (
                    <ActivityControls
                      activityId={selected.data.pendingActivity.activityId}
                      paused={selected.data.pendingActivity.paused}
                      onAction={showAction}
                    />
                  )}
                </div>
              )}
              {referenceNode && (
                <div className="viewer-panel p-3">
                  <h2 className="font-semibold text-sm">
                    Selected: {stepPresentation[selected.data.status].label}{' '}
                    <span className="text-slate-400 mx-2">/</span> Reference:{' '}
                    {stepPresentation[referenceNode.data.status].label}
                  </h2>
                </div>
              )}
              <PayloadDetails node={selected.data} />
              {referenceNode && (
                <section
                  className="viewer-panel p-4 flex flex-col gap-3"
                  data-testid="reference-node-details"
                >
                  <div>
                    <h2 className="font-semibold">Reference run</h2>
                    <Link
                      className="viewer-text-button break-all font-mono text-xs"
                      to={workflowPath(namespace, workflowId, compareId)}
                    >
                      {compareId}
                    </Link>
                    <p className="text-sm">{stepPresentation[referenceNode.data.status].label}</p>
                  </div>
                  <PayloadDetails node={referenceNode.data} />
                </section>
              )}
              <details>
                <summary className="cursor-pointer font-semibold">Raw Temporal events</summary>
                <JsonValue value={selected.data.rawEvents} empty="No events" />
              </details>
              <p className="text-xs text-slate-500">
                Default json/plain payloads are decoded. Custom codecs and encrypted payloads remain
                in their original encoding.
              </p>
            </div>
          )}
        </SheetContent>
      </Sheet>
      {action && (
        <ActionDialog
          context={action}
          {...{ workflowId, runId, points, latestRunId }}
          onClose={() => setAction(null)}
          onSubmit={submitAction}
        />
      )}
    </div>
  );
}
