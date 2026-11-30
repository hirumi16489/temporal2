import type {
  ActionRequest,
  ExecutionAction,
  ListWorkflowExecutionsResponse,
  RunList,
  WorkflowSnapshot,
  WorkflowStartDraft,
  WorkflowStartRequest,
} from '../types/schema';

export const viewerConfig = {
  namespace: 'default',
  pollIntervalMs: 2000,
  writeActions: false,
  allowedActions: [] as ExecutionAction[],
  startWorkflowEnabled: false,
};
export async function loadConfig() {
  const config = await getJson('/api/config');
  viewerConfig.namespace = config.namespace;
  viewerConfig.pollIntervalMs = config.pollIntervalMs;
  viewerConfig.writeActions = config.writeActions === true;
  viewerConfig.allowedActions = Array.isArray(config.allowedActions) ? config.allowedActions : [];
  viewerConfig.startWorkflowEnabled = config.startWorkflowEnabled === true;
}
async function getJson(path: string, signal?: AbortSignal, body?: object) {
  const response = await fetch(path, {
    signal,
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || `Viewer API returned ${response.status}`);
  }
  return response.json();
}
export function searchWorkflows(
  query: string,
  namespace: string,
  nextPageToken = '',
  signal?: AbortSignal,
): Promise<ListWorkflowExecutionsResponse> {
  return getJson('/api/search?' + new URLSearchParams({ query, namespace, nextPageToken }), signal);
}
export function getWorkflowSnapshot(
  id: string,
  runId: string,
  namespace: string,
  signal?: AbortSignal,
): Promise<WorkflowSnapshot> {
  return getJson('/api/workflow?' + new URLSearchParams({ id, runId, namespace }), signal);
}
export function getRunList(
  id: string,
  runId: string,
  namespace: string,
  nextPageToken = '',
  signal?: AbortSignal,
): Promise<RunList> {
  return getJson(
    '/api/runs?' + new URLSearchParams({ id, runId, namespace, nextPageToken }),
    signal,
  );
}
export function executeAction(request: ActionRequest): Promise<{ runId?: string }> {
  return getJson('/api/action', undefined, request);
}
export function getWorkflowStartDraft(signal?: AbortSignal): Promise<WorkflowStartDraft> {
  return getJson('/api/start', signal);
}
export function startWorkflow(
  request: WorkflowStartRequest,
): Promise<{ namespace: string; workflowId: string; runId: string }> {
  return getJson('/api/start', undefined, request);
}
