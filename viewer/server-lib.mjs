import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resetPoints, runLineage, visibilityLiteral } from './history.mjs';

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.map': 'application/json',
};
const activityActions = new Set(['pause-activity', 'unpause-activity', 'reset-activity']);
const workflowActions = new Set(['reset', 'cancel', 'terminate']);
const viewerIdentity = 'temporal-execution-viewer';
const viewerWorkflowId =
  /^mailbox-viewer-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
function pathSegment(value) {
  if (value === '.' || value === '..')
    throw httpError(400, 'Dot-only identifiers cannot be routed through the Temporal UI API');
  return encodeURIComponent(value);
}
async function readJson(req, maxBytes = 32_768) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? ''))
    throw httpError(415, 'Use a JSON request body');
  const origin = req.headers.origin;
  if (
    req.headers['sec-fetch-site'] === 'cross-site' ||
    (origin &&
      (!/^https?:\/\//.test(origin) ||
        !URL.canParse(origin) ||
        new URL(origin).host !== req.headers.host))
  )
    throw httpError(403, 'Cross-origin management request rejected');
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw httpError(413, 'Request body is too large');
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, 'Invalid JSON');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw httpError(400, 'Use a JSON object for the request');
  return body;
}
async function readAction(req) {
  const body = await readJson(req);
  if (
    ![body.namespace, body.workflowId, body.runId].every(
      (x) => typeof x === 'string' && x.length > 0,
    )
  )
    throw httpError(400, 'Namespace, workflow ID and run ID are required');
  if (!workflowActions.has(body.action) && !activityActions.has(body.action))
    throw httpError(400, 'Unsupported management action');
  if (activityActions.has(body.action) && (typeof body.activityId !== 'string' || !body.activityId))
    throw httpError(400, 'An exact pending Activity ID is required');
  if (
    body.action === 'reset' &&
    (typeof body.eventId !== 'string' || !/^[1-9][0-9]*$/.test(body.eventId))
  )
    throw httpError(400, 'A Workflow Task event ID is required');
  if (workflowActions.has(body.action) && (typeof body.reason !== 'string' || !body.reason.trim()))
    throw httpError(400, 'Provide a reason for this workflow action');
  return body;
}

export function createViewerServer({
  endpoint = 'http://localhost:8233',
  namespace = 'default',
  assets = fileURLToPath(new URL('../build/viewer/', import.meta.url)),
  request = fetch,
  writeActions = false,
  startCatalog = [],
} = {}) {
  const upstream = new URL(endpoint);
  if (!['http:', 'https:'].includes(upstream.protocol))
    throw new Error('Temporal UI endpoint must be HTTP(S)');
  const root = resolve(assets);
  return createServer(async (req, res) => {
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    const abort = new AbortController();
    res.once('close', () => abort.abort());
    async function upstreamJson(path, params = {}, body, headers = {}) {
      const url = new URL(upstream.href);
      url.pathname = upstream.pathname.replace(/\/$/, '') + path;
      url.search = new URLSearchParams(params).toString();
      const response = await request(url, {
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]),
        ...(body === undefined
          ? {}
          : {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...headers },
              redirect: 'error',
              body: JSON.stringify(body),
            }),
      });
      if (!response.ok) {
        const problem = await response.json().catch(() => ({}));
        throw httpError(
          response.status,
          problem.message || problem.error || `Temporal API returned ${response.status}`,
        );
      }
      if (response.status === 204) return {};
      return response.json();
    }
    const nsPath = (ns) => `/api/v1/namespaces/${pathSegment(ns)}/workflows`;
    const workflowPath = (ns, id) => `${nsPath(ns)}/${pathSegment(id)}`;
    const describe = (path, runId) => upstreamJson(path, runId ? { 'execution.runId': runId } : {});
    const info = (description) => description.workflowExecutionInfo ?? description.executionInfo;
    async function history(path, runId, maxPages = 1000) {
      const events = [];
      let nextPageToken = '';
      for (let page = 0; page < maxPages; page++) {
        const data = await upstreamJson(path + '/history', {
          'execution.runId': runId,
          nextPageToken,
          maximumPageSize: '1000',
        });
        events.push(...(data.history?.events ?? []));
        nextPageToken = data.nextPageToken ?? '';
        if (!nextPageToken) return events;
      }
      throw httpError(413, 'History exceeds viewer page limit; inspect it in Temporal UI');
    }

    async function listRuns(ns, id, selectedId, token) {
      const path = workflowPath(ns, id);
      // Visibility is eventually consistent. Also resolve the actual current run through Describe.
      const [visible, latest] = await Promise.all([
        upstreamJson(nsPath(ns), {
          query: 'WorkflowId = ' + visibilityLiteral(id),
          pageSize: '12',
          nextPageToken: token,
        }),
        describe(path).then(info),
      ]);
      const entries = new Map(
        (visible.executions ?? [])
          .filter((entry) => entry.execution?.workflowId === id)
          .map((entry) => [entry.execution.runId, entry]),
      );
      if (!token) {
        if (latest?.execution?.workflowId === id) entries.set(latest.execution.runId, latest);
        if (selectedId && !entries.has(selectedId)) {
          const selected = info(await describe(path, selectedId));
          if (selected?.execution?.workflowId === id)
            entries.set(selected.execution.runId, selected);
        }
      }
      const records = [...entries.values()];
      const runs = [];
      // Keep a bounded number of concurrent history reads per list request.
      for (let start = 0; start < records.length; start += 4) {
        runs.push(
          ...(await Promise.all(
            records.slice(start, start + 4).map(async (record) => {
              try {
                const events = await history(path, record.execution.runId, 20);
                return {
                  info: record,
                  ...runLineage(events, record.execution.runId),
                  historyAvailable: true,
                };
              } catch {
                return { info: record, historyAvailable: false };
              }
            }),
          )),
        );
      }
      return {
        runs,
        latestRunId: latest?.execution?.runId,
        nextPageToken: visible.nextPageToken ?? '',
      };
    }

    async function managementSession() {
      const url = new URL(upstream.href);
      url.pathname = upstream.pathname.replace(/\/$/, '') + '/api/v1/settings';
      url.search = '';
      const response = await request(url, {
        signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]),
        redirect: 'error',
      });
      if (!response.ok)
        throw httpError(response.status, 'Cannot read Temporal UI management settings');
      const settings = await response.json();
      const all = [...workflowActions, ...activityActions];
      const disabled = {
        reset: settings.WorkflowResetDisabled,
        cancel: settings.WorkflowCancelDisabled,
        terminate: settings.WorkflowTerminateDisabled,
        'pause-activity': settings.ActivityCommandsDisabled,
        'unpause-activity': settings.ActivityCommandsDisabled,
        'reset-activity': settings.ActivityCommandsDisabled,
      };
      const allowed = settings.DisableWriteActions ? [] : all.filter((action) => !disabled[action]);
      // Obtain the upstream's own CSRF cookie via its normal settings GET, and
      // return the cookie/header pair for this server-side request only.
      const cookie = response.headers
        .getSetCookie()
        .filter((entry) => entry.startsWith('_csrf='))
        .at(-1)
        ?.split(';', 1)[0];
      return {
        allowed,
        startEnabled: !settings.DisableWriteActions && !settings.StartWorkflowDisabled,
        headers: cookie ? { Cookie: cookie, 'X-CSRF-Token': cookie.slice('_csrf='.length) } : {},
      };
    }
    async function startWorkflow(body, headers) {
      const { workflowType, workflowId, taskQueue } = body;
      if (typeof workflowId !== 'string' || !viewerWorkflowId.test(workflowId))
        throw httpError(400, 'Use the generated Workflow ID');
      const entry = startCatalog.find((item) => item.workflowType === workflowType);
      const route = entry?.queues.find((item) =>
        taskQueue === undefined ? item.default : item.taskQueue === taskQueue,
      );
      if (!route) throw httpError(400, 'Select an eligible task queue for this workflow type');
      const input = Object.hasOwn(body, 'input')
        ? {
            payloads: [
              {
                metadata: { encoding: Buffer.from('json/plain').toString('base64') },
                data: Buffer.from(JSON.stringify(body.input)).toString('base64'),
              },
            ],
          }
        : undefined;
      const result = await upstreamJson(
        workflowPath(namespace, workflowId),
        {},
        {
          namespace,
          workflowId,
          workflowType: { name: workflowType },
          taskQueue: { name: route.taskQueue },
          input,
          identity: viewerIdentity,
          requestId: workflowId,
          workflowIdReusePolicy: 'WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE',
        },
        headers,
      );
      if (typeof result.runId !== 'string' || !result.runId)
        throw httpError(502, 'Temporal did not return a Run ID');
      return { namespace, workflowId, runId: result.runId };
    }
    async function executeAction(body) {
      const { action, namespace: ns, workflowId, runId, activityId, eventId } = body;
      const path = workflowPath(ns, workflowId);
      const session = await managementSession();
      if (!session.allowed.includes(action))
        throw httpError(403, 'This action is disabled by the Temporal UI configuration');
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      const requestId = randomUUID();
      const identity = viewerIdentity;
      const workflowExecution = { workflowId, runId };
      if (action === 'reset') {
        const events = await history(path, runId);
        if (!resetPoints(events).some((point) => point.eventId === eventId))
          throw httpError(400, 'Select a valid Workflow Task event from the selected run');
        return upstreamJson(
          path + '/reset',
          {},
          {
            namespace: ns,
            workflowExecution,
            workflowTaskFinishEventId: eventId,
            reason,
            requestId,
            identity,
          },
          session.headers,
        );
      }
      if (activityActions.has(action)) {
        const description = await describe(path, runId);
        if (
          !(description.pendingActivities ?? []).some(
            (activity) => activity.activityId === activityId,
          )
        )
          throw httpError(409, 'This activity is no longer pending. Refresh the run.');
        const operation = action.split('-')[0];
        return upstreamJson(
          path + '/activities/' + pathSegment(activityId) + '/' + operation,
          {},
          {
            namespace: ns,
            workflowId,
            runId,
            activityId,
            identity,
            requestId,
            ...(operation === 'reset' ? {} : { reason }),
          },
          session.headers,
        );
      }
      return upstreamJson(
        path + '/' + action,
        {},
        {
          namespace: ns,
          workflowExecution,
          reason,
          identity,
          ...(action === 'cancel' ? { requestId } : {}),
        },
        session.headers,
      );
    }

    try {
      const url = new URL(req.url, 'http://viewer');
      if (url.pathname === '/api/start' && (req.method === 'GET' || req.method === 'POST')) {
        if (!writeActions || !startCatalog.length)
          return send(403, { error: 'Workflow starts are disabled for this viewer' });
        const body = req.method === 'POST' ? await readJson(req, 2 * 1024 * 1024) : undefined;
        const session = await managementSession();
        if (!session.startEnabled)
          return send(403, {
            error: 'Workflow starts are disabled by the Temporal UI configuration',
          });
        if (!body)
          return send(200, {
            namespace,
            workflowId: 'mailbox-viewer-' + randomUUID(),
            workflows: startCatalog,
          });
        return send(200, await startWorkflow(body, session.headers));
      }
      if (req.method === 'POST' && url.pathname === '/api/action') {
        if (!writeActions)
          return send(403, { error: 'Management actions are disabled for this viewer' });
        const result = await executeAction(await readAction(req));
        return send(200, result);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD')
        return send(405, { error: 'Method not allowed' });
      if (url.pathname === '/health') return send(200, { status: 'ok' });
      if (url.pathname === '/api/config') {
        const session = writeActions ? await managementSession().catch(() => undefined) : undefined;
        const allowedActions = session?.allowed ?? [];
        return send(200, {
          namespace,
          pollIntervalMs: 2000,
          writeActions: allowedActions.length > 0,
          allowedActions,
          startWorkflowEnabled: !!session?.startEnabled && startCatalog.length > 0,
        });
      }
      if (url.pathname.startsWith('/api/')) {
        const ns = url.searchParams.get('namespace') || namespace;
        const id = url.searchParams.get('id');
        const runId = url.searchParams.get('runId');
        const token = url.searchParams.get('nextPageToken') || '';
        if (url.pathname === '/api/search') {
          const data = await upstreamJson(nsPath(ns), {
            query: url.searchParams.get('query') || '',
            nextPageToken: token,
            pageSize: '50',
          });
          return send(200, data);
        }
        if (url.pathname === '/api/runs') {
          if (!id) return send(400, { error: 'A workflow ID is required' });
          return send(200, await listRuns(ns, id, runId, token));
        }
        if (url.pathname === '/api/workflow') {
          if (!id || !runId) return send(400, { error: 'id and runId are required' });
          const path = workflowPath(ns, id);
          // Describe first. If closed, the following history fetch includes its terminal event.
          const description = await describe(path, runId);
          return send(200, { events: await history(path, runId), description });
        }
        return send(404, { error: 'Unknown API route' });
      }
      let path = resolve(root, '.' + decodeURIComponent(url.pathname));
      if (path !== root && !path.startsWith(root + sep))
        return send(403, { error: 'Forbidden path' });
      if (path === root || !extname(path)) path = resolve(root, 'index.html');
      let content;
      try {
        content = await readFile(path);
      } catch {
        return send(404, { error: 'Asset not found. Run npm run build.' });
      }
      res.writeHead(200, {
        'Content-Type': mime[extname(path)] || 'application/octet-stream',
        'Cache-Control': path.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : content);
    } catch (error) {
      if (!res.destroyed) send(error.status || 502, { error: error.message });
    }
  });
}
