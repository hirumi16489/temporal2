import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createViewerServer } from '../../viewer/server-lib.mjs';
test('viewer encodes identifiers, follows paginated history and exposes only read operations', async () => {
  const paths = [];
  const server = createViewerServer({
    endpoint: 'http://127.0.0.1:8233',
    namespace: 'custom',
    request: async (url) => {
      paths.push(url);
      if (url.pathname.endsWith('/history'))
        return Response.json(
          url.searchParams.get('nextPageToken')
            ? { history: { events: [{ eventId: '2' }] } }
            : { history: { events: [{ eventId: '1' }] }, nextPageToken: '+/token=' },
        );
      return Response.json({
        workflowExecutionInfo: { status: 'WORKFLOW_EXECUTION_STATUS_COMPLETED' },
      });
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    assert.equal((await (await fetch(base + '/api/config')).json()).namespace, 'custom');
    const response = await fetch(
      base +
        '/api/workflow?' +
        new URLSearchParams({ id: 'mailbox/a?b', runId: 'run', namespace: 'ns/name' }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(
      (await response.json()).events.map((e) => e.eventId),
      ['1', '2'],
    );
    assert.match(paths[0].pathname, /ns%2Fname\/workflows\/mailbox%2Fa%3Fb$/);
    assert.equal(paths[2].searchParams.get('nextPageToken'), '+/token=');
    assert.equal((await fetch(base + '/api/workflow')).status, 400);
    assert.equal((await fetch(base + '/api/search', { method: 'POST' })).status, 405);
    assert.equal((await fetch(base + '/api/start')).status, 403);
    assert.equal((await fetch(base + '/api/missing')).status, 404);
    assert.equal((await fetch(base + '/workflow/default/id/run')).status, 200);
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
});

test('viewer forwards only allowed native actions with the upstream CSRF session and an explicit run', async () => {
  const posts = [];
  let settings = { WorkflowResetDisabled: true };
  const server = createViewerServer({
    writeActions: true,
    request: async (url, options) => {
      if (url.pathname.endsWith('/settings'))
        return Response.json(settings, {
          headers: { 'Set-Cookie': '_csrf=local-test-cookie; Path=/' },
        });
      if (options?.method === 'POST') {
        posts.push({
          path: url.pathname,
          body: JSON.parse(options.body),
          headers: options.headers,
        });
        return Response.json({ runId: 'new-run' });
      }
      if (url.pathname.endsWith('/history'))
        return Response.json({
          history: { events: [{ eventId: '2', eventType: 'EVENT_TYPE_WORKFLOW_TASK_COMPLETED' }] },
        });
      return Response.json({ pendingActivities: [{ activityId: 'sample-activity' }] });
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const action = (values, headers = {}) =>
    fetch(base + '/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({
        namespace: 'default',
        workflowId: 'mailbox-example',
        runId: 'original-run',
        reason: 'Test',
        ...values,
      }),
    });
  try {
    assert.ok(!(await (await fetch(base + '/api/config')).json()).allowedActions.includes('reset'));
    assert.equal((await action({ action: 'reset', eventId: '2' })).status, 403);
    assert.equal(posts.length, 0);
    settings = {};
    assert.equal((await action({ action: 'reset', eventId: '3' })).status, 400);
    assert.equal((await action({ action: 'unsupported' })).status, 400);
    assert.equal(
      (await action({ action: 'cancel' }, { Origin: 'https://example.invalid' })).status,
      403,
    );
    assert.equal(posts.length, 0);
    assert.deepEqual(await (await action({ action: 'reset', eventId: '2' })).json(), {
      runId: 'new-run',
    });
    assert.equal(posts[0].path, '/api/v1/namespaces/default/workflows/mailbox-example/reset');
    assert.deepEqual(posts[0].body.workflowExecution, {
      workflowId: 'mailbox-example',
      runId: 'original-run',
    });
    assert.equal(posts[0].body.workflowTaskFinishEventId, '2');
    assert.equal(posts[0].headers['X-CSRF-Token'], 'local-test-cookie');
    assert.equal(posts[0].headers.Cookie, '_csrf=local-test-cookie');
    assert.match(posts[0].body.requestId, /^[0-9a-f-]{36}$/);
    assert.equal(
      (await action({ action: 'pause-activity', activityId: 'not-pending' })).status,
      409,
    );
    assert.equal(
      (await action({ action: 'pause-activity', activityId: 'sample-activity' })).status,
      200,
    );
    assert.equal(posts[1].body.runId, 'original-run');
    assert.match(posts[1].path, /sample-activity\/pause$/);
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
});
