import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Play } from 'lucide-react';
import { getWorkflowStartDraft, startWorkflow, viewerConfig } from '../api/client';
import { workflowPath } from '../lib/execution';
import type { WorkflowStartDraft } from '../types/schema';

function StartForm({ draft }: { draft: WorkflowStartDraft }) {
  const navigate = useNavigate();
  const [workflowType, setWorkflowType] = useState(draft.workflows[0]?.workflowType ?? '');
  const [queue, setQueue] = useState('');
  const [input, setInput] = useState('');
  const [inputError, setInputError] = useState('');
  const start = useMutation({ mutationFn: startWorkflow });
  const queues = draft.workflows.find((entry) => entry.workflowType === workflowType)?.queues ?? [];
  const taskQueue =
    queue || queues.find((entry) => entry.default)?.taskQueue || queues[0]?.taskQueue || '';

  return (
    <form
      className="viewer-panel p-5 sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        start.reset();
        let value: unknown;
        try {
          if (input.trim()) value = JSON.parse(input);
          setInputError('');
        } catch {
          setInputError('Enter valid JSON.');
          return;
        }
        start.mutate(
          {
            workflowType,
            workflowId: draft.workflowId,
            taskQueue,
            ...(value !== undefined && { input: value }),
          },
          {
            onSuccess: (result) =>
              navigate(workflowPath(result.namespace, result.workflowId, result.runId)),
          },
        );
      }}
    >
      <fieldset disabled={start.isPending} className="grid gap-5">
        <div className="grid gap-4 md:grid-cols-2">
          <label className="viewer-field">
            <span>Workflow type</span>
            <select
              value={workflowType}
              required
              onChange={(event) => {
                setWorkflowType(event.target.value);
                setQueue('');
              }}
            >
              {draft.workflows.map(({ workflowType: type }) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="viewer-field">
            <span>Task queue</span>
            <select value={taskQueue} required onChange={(event) => setQueue(event.target.value)}>
              {queues.map((route) => (
                <option key={route.taskQueue} value={route.taskQueue}>
                  {route.taskQueue}
                  {route.default ? ' (default)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="viewer-field">
            <span>Workflow ID</span>
            <input
              readOnly
              value={draft.workflowId}
              className="font-mono"
              onFocus={(event) => event.target.select()}
            />
          </label>
          <label className="viewer-field">
            <span>Namespace</span>
            <input readOnly value={draft.namespace} />
          </label>
        </div>
        <label className="viewer-field">
          <span>JSON input</span>
          <textarea
            rows={10}
            value={input}
            spellCheck={false}
            className="font-mono"
            onChange={(event) => setInput(event.target.value)}
            aria-invalid={!!inputError}
          />
          <span className="text-xs text-slate-500">
            One JSON value. Leave empty for a workflow that takes no input.
          </span>
        </label>
        {(inputError || start.error) && (
          <div className="viewer-error" role="alert">
            {inputError || start.error?.message}
          </div>
        )}
        <button
          type="submit"
          className="viewer-button viewer-button-primary justify-self-start"
          disabled={!workflowType || !taskQueue}
        >
          <Play size={14} /> {start.isPending ? 'Starting…' : 'Start workflow'}
        </button>
      </fieldset>
    </form>
  );
}

export default function StartWorkflow() {
  const draft = useQuery({
    queryKey: ['workflow-start-draft'],
    queryFn: ({ signal }) => getWorkflowStartDraft(signal),
    enabled: viewerConfig.startWorkflowEnabled,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });
  return (
    <div className="flex flex-col gap-5">
      <Link to="/" className="viewer-text-button self-start">
        <ArrowLeft size={14} /> Executions
      </Link>
      <h1 className="viewer-title">Start workflow</h1>
      {!viewerConfig.startWorkflowEnabled ? (
        <div className="viewer-warning" role="alert">
          Workflow starts are disabled for this viewer.
        </div>
      ) : draft.error ? (
        <div className="viewer-error" role="alert">
          {draft.error.message}
        </div>
      ) : draft.data ? (
        <StartForm draft={draft.data} />
      ) : (
        <div className="viewer-panel p-5" role="status">
          Loading workflow types…
        </div>
      )}
    </div>
  );
}
