import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Client } from '@temporalio/client';
import { NativeConnection } from '@temporalio/worker';
import security from '../../build/backend/demo/src/security/index.js';
import simulator from '../../build/backend/demo/src/simulator/index.js';
import adapters from '../../build/backend/demo/src/adapters/index.js';
import runtime from '../../build/backend/src/platform/worker-runtime/registration.js';
import catalog from '../../build/backend/workers/catalog.js';
import fixtures from '../../build/backend/demo/src/fixtures/index.js';
import contracts from '../../build/backend/src/mailbox/application/contracts/index.js';
import routing from '../../build/backend/src/routing/index.js';
import { createViewerServer } from '../../viewer/server-lib.mjs';
import { resetPoints } from '../../viewer/history.mjs';
import { buildFixedGraph } from '../../viewer/src/lib/fixed-graph.ts';
import {
  securityDemoOptions,
  spawnSecureTemporal,
  waitForTemporal,
} from '../../scripts/temporal.mjs';

async function freePorts(count) {
  const listeners = Array.from({ length: count }, () => createServer());
  try {
    await Promise.all(
      listeners.map(
        (listener) =>
          new Promise((ready, fail) => {
            listener.once('error', fail);
            listener.listen(0, '127.0.0.1', ready);
          }),
      ),
    );
    return listeners.map((listener) => listener.address().port);
  } finally {
    await Promise.all(
      listeners
        .filter((listener) => listener.listening)
        .map((listener) => new Promise((done) => listener.close(done))),
    );
  }
}

async function json(url, options) {
  const response = await fetch(url, options);
  assert.ok(response.ok, response.status + ' ' + (await response.clone().text()));
  return response.json();
}
async function eventually(fn) {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error('Pending activity or run was not observed');
}
async function exerciseViewer(backend, backendUrl, viewerUrl, client, viewerClient, gates) {
  const namespace = 'default';
  const snapshot = (handle, runId = handle.firstExecutionRunId) =>
    json(
      viewerUrl +
        '/api/workflow?' +
        new URLSearchParams({ id: handle.workflowId, runId, namespace }),
    );
  const action = (handle, action, details = {}) =>
    json(viewerUrl + '/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        namespace,
        workflowId: handle.workflowId,
        runId: handle.firstExecutionRunId,
        reason: 'mTLS viewer integration',
        ...details,
      }),
    });
  function start(id, scenario = {}) {
    const request = fixtures.example('PERSONAL', id);
    backend.setScenario(request.requestId, { latencyMs: 0, propagationMs: 0, ...scenario });
    return client.workflow.start(contracts.WorkflowTypes.PERSONAL, {
      workflowId: 'mailbox-client-a-' + id,
      args: [request],
      taskQueue: catalog.workerDefinition('latency-sensitive-requests').taskQueue,
    });
  }
  function gate(id) {
    let release;
    const pending = new Promise((done) => {
      release = done;
    });
    gates.set(id, { pending, release });
    return release;
  }
  try {
    const config = await json(viewerUrl + '/api/config');
    assert.equal(config.writeActions, true);
    assert.equal(config.startWorkflowEnabled, true);
    assert.deepEqual(
      new Set(config.allowedActions),
      new Set([
        'reset',
        'cancel',
        'terminate',
        'pause-activity',
        'unpause-activity',
        'reset-activity',
      ]),
    );
    const draft = await json(viewerUrl + '/api/start');
    const input = fixtures.example('ROOM', 'mtls-viewer-launch');
    backend.setScenario(input.requestId, { latencyMs: 0, propagationMs: 0 });
    const launch = await json(viewerUrl + '/api/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        workflowType: contracts.WorkflowTypes.ROOM,
        workflowId: draft.workflowId,
        taskQueue: routing.workflowQueue(contracts.WorkflowTypes.ROOM),
        input,
      }),
    });
    const launched = viewerClient.workflow.getHandle(launch.workflowId, launch.runId);
    assert.equal((await launched.result()).status, 'READY');
    await assert.rejects(
      viewerClient.workflow.start(contracts.WorkflowTypes.ROOM, {
        workflowId: 'mailbox-viewer-wrong-route',
        taskQueue: routing.workflowQueue(contracts.WorkflowTypes.PERSONAL),
        args: [input],
      }),
      /permission|unauthorized/i,
    );
    const failed = await start('mtls-viewer-recovery', { failConfiguration: true });
    await assert.rejects(failed.result());
    const old = await snapshot(failed);
    const point = resetPoints(old.events).find((entry) => entry.recommended);
    assert.ok(point?.activities.includes('configureMailbox'));
    const before = (await json(backendUrl + '/state')).events.length;
    backend.setScenario('mtls-viewer-recovery', { latencyMs: 0, propagationMs: 0 });
    const restored = await action(failed, 'reset', { eventId: point.eventId });
    assert.notEqual(restored.runId, failed.firstExecutionRunId);
    assert.equal(
      (await client.workflow.getHandle(failed.workflowId, restored.runId).result()).status,
      'READY',
    );
    const recovered = await snapshot(failed, restored.runId);
    assert.equal(buildFixedGraph(recovered).nodes.filter((node) => node.data.reused).length, 3);
    assert.match((await snapshot(failed)).description.workflowExecutionInfo.status, /FAILED/);
    assert.deepEqual(
      (await json(backendUrl + '/state')).events.slice(before).map((event) => event.path),
      ['/configure', '/owners'],
    );
    const lineage = await eventually(async () => {
      const response = await json(
        viewerUrl +
          '/api/runs?' +
          new URLSearchParams({ id: failed.workflowId, runId: restored.runId, namespace }),
      );
      return response.runs.length === 2 ? response : undefined;
    });
    assert.equal(
      lineage.runs.find((run) => run.info.execution.runId === restored.runId).relation.sourceRunId,
      failed.firstExecutionRunId,
    );

    const releaseActivity = gate('mtls-viewer-activity');
    const running = await start('mtls-viewer-activity');
    const activity = await eventually(async () =>
      (await snapshot(running)).description.pendingActivities?.find(
        (entry) => entry.activityType?.name === 'provisionMailbox' && /STARTED/.test(entry.state),
      ),
    );
    const activityId = activity.activityId;
    await action(running, 'pause-activity', { activityId });
    await eventually(async () =>
      (await snapshot(running)).description.pendingActivities?.find(
        (entry) => entry.activityId === activityId && entry.paused,
      ),
    );
    await action(running, 'unpause-activity', { activityId });
    await eventually(async () =>
      (await snapshot(running)).description.pendingActivities?.find(
        (entry) => entry.activityId === activityId && !entry.paused,
      ),
    );
    await action(running, 'reset-activity', { activityId });
    releaseActivity();
    assert.equal((await running.result()).status, 'READY');

    for (const [operation, status] of [
      ['cancel', 'CANCELLED'],
      ['terminate', 'TERMINATED'],
    ]) {
      const id = 'mtls-viewer-' + operation;
      const release = gate(id);
      const handle = await start(id);
      await eventually(async () => (await snapshot(handle)).description.pendingActivities?.length);
      await action(handle, operation);
      release();
      await assert.rejects(handle.result());
      assert.equal((await handle.describe()).status.name, status);
    }
  } finally {
    for (const entry of gates.values()) entry.release();
  }
}

test(
  'native Temporal authorizer enforces certificate-based workflow rules',
  { timeout: 120_000 },
  async () => {
    const parent = mkdtempSync(join(tmpdir(), 'mailbox-mtls-'));
    const directory = join(parent, 'pki');
    const gates = new Map();
    const backend = simulator.createMailboxTestServer(undefined, {
      async beforeOperation({ path, input }) {
        if (path === '/mailboxes' && gates.has(input?.requestId))
          await gates.get(input.requestId).pending;
      },
    });
    let server,
      exited,
      connection,
      viewerConnection,
      appConnection,
      viewerHttp,
      logs = '';
    try {
      security.createSecurityCertificates(directory, 'default');
      // Exercise migration from a pre-existing demo without granting the old certificate write access.
      const policyPath = join(directory, 'policy.json');
      const policy = JSON.parse(readFileSync(policyPath, 'utf8'));
      const retired = policy.viewerCertificateFingerprints;
      renameSync(join(directory, 'viewer.crt'), join(directory, 'reader.crt'));
      renameSync(join(directory, 'viewer.key'), join(directory, 'reader.key'));
      delete policy.viewerCertificateFingerprints;
      delete policy.viewerWorkflowTaskQueues;
      policy.readerCertificateFingerprints = retired;
      writeFileSync(policyPath, JSON.stringify(policy));
      security.createSecurityCertificates(directory, 'default');
      const migrated = JSON.parse(readFileSync(policyPath, 'utf8'));
      assert.ok(!Object.hasOwn(migrated, 'readerCertificateFingerprints'));
      assert.notDeepEqual(migrated.viewerCertificateFingerprints, retired);
      security.createSecurityCertificates(directory, 'default');
      assert.deepEqual(JSON.parse(readFileSync(policyPath, 'utf8')), migrated);
      const [frontend, ui, viewer, simulatorPort] = await freePorts(4);
      const options = securityDemoOptions({
        ...process.env,
        SECURITY_DEMO_DIR: directory,
        SECURITY_SERVER_ADDRESS: '127.0.0.1:' + frontend,
        SECURITY_UI_PORT: String(ui),
        SECURITY_VIEWER_PORT: String(viewer),
        SECURITY_SIMULATOR_PORT: String(simulatorPort),
        TEMPORAL_NAMESPACE: 'default',
      });
      backend.listen(simulatorPort, '127.0.0.1');
      await once(backend, 'listening');
      server = spawnSecureTemporal(options);
      exited = once(server, 'exit');
      server.stdout.on('data', (chunk) => {
        logs += chunk;
      });
      server.stderr.on('data', (chunk) => {
        logs += chunk;
      });
      await waitForTemporal(server, options.address, () => false, options.tls);
      connection = await NativeConnection.connect({ address: options.address, tls: options.tls });
      viewerConnection = await security.connectSecurityClient(directory, 'viewer', options.address);
      const client = new Client({ connection: viewerConnection, namespace: 'default' });
      await assert.rejects(security.connectSecurityClient(directory, 'reader', options.address));
      await assert.rejects(
        viewerConnection.workflowService.listWorkflowExecutions({ namespace: 'other', query: '' }),
        (error) => error.code === 7,
      );
      appConnection = await security.connectSecurityClient(directory, 'client-a', options.address);
      const application = new Client({ connection: appConnection, namespace: 'default' });
      viewerHttp = createViewerServer({
        endpoint: options.children.TEMPORAL_UI_URL,
        namespace: 'default',
        writeActions: options.children.VIEWER_ENABLE_WRITE_ACTIONS === 'true',
        startCatalog: routing.workflowStartCatalog(),
      });
      viewerHttp.listen(viewer, '127.0.0.1');
      await once(viewerHttp, 'listening');
      const viewerUrl = 'http://127.0.0.1:' + viewer;
      const workers = [];
      for (const name of ['latency-sensitive-requests', 'bulk']) {
        const activities = adapters.createTestMailboxActivities(
          options.children.MAILBOX_TEST_BACKEND_URL,
          catalog.workerDefinition(name).taskQueue,
        );
        workers.push(await runtime.createWorker(connection, 'default', name, activities));
      }
      const runs = await workers[0].runUntil(() =>
        workers[1].runUntil(async () => {
          const result = await security.runSecurityMatrix(directory, options.address, 'default');
          assert.equal(result.length, 2);
          const snapshot = await json(options.children.MAILBOX_TEST_BACKEND_URL + '/state');
          assert.equal(Object.keys(snapshot.mailboxes).length, 2);
          await exerciseViewer(
            backend,
            options.children.MAILBOX_TEST_BACKEND_URL,
            viewerUrl,
            application,
            client,
            gates,
          );
          return result;
        }),
      );
      const audits = logs
        .split('\n')
        .filter((line) => line.includes('"msg":"temporal authorization"'))
        .map((line) => JSON.parse(line));
      for (const principal of ['client-a', 'client-b']) {
        assert.ok(
          audits.some(
            (event) =>
              event.principal === principal &&
              event.method === 'StartWorkflowExecution' &&
              event.decision === 'ALLOW',
          ),
        );
        assert.ok(
          audits.some(
            (event) =>
              event.principal === principal &&
              event.method === 'StartWorkflowExecution' &&
              event.decision === 'DENY',
          ),
        );
      }
      assert.ok(
        audits.some(
          (event) => event.principal === 'unrecognized-certificate' && event.decision === 'DENY',
        ),
      );
      for (const method of [
        'ResetWorkflowExecution',
        'RequestCancelWorkflowExecution',
        'TerminateWorkflowExecution',
        'PauseActivityExecution',
        'UnpauseActivityExecution',
        'ResetActivityExecution',
      ]) {
        assert.ok(
          audits.some(
            (event) =>
              event.principal === 'workflow-viewer' &&
              event.method === method &&
              event.decision === 'ALLOW' &&
              event.workflowId.startsWith('mailbox-client-a-mtls-viewer-'),
          ),
          'Missing viewer audit for ' + method,
        );
      }
      for (const event of audits.filter(
        (record) =>
          record.method === 'StartWorkflowExecution' &&
          record.namespace === 'default' &&
          record.decision === 'DENY',
      )) {
        await assert.rejects(client.workflow.getHandle(event.workflowId).describe(), {
          name: 'WorkflowNotFoundError',
        });
      }
      const response = await fetch(
        options.children.TEMPORAL_UI_URL + '/api/v1/namespaces/default/workflows',
      );
      assert.equal(response.status, 200, await response.clone().text());
      const history = JSON.stringify(await response.json());
      for (const run of runs) assert.ok(history.includes(run.workflowId));
    } catch (error) {
      error.message += '\n' + logs.split('\n').slice(-25).join('\n');
      throw error;
    } finally {
      if (viewerHttp) {
        viewerHttp.closeAllConnections();
        await new Promise((done) => viewerHttp.close(done));
      }
      await appConnection?.close();
      await viewerConnection?.close();
      await connection?.close();
      if (server && server.exitCode === null && server.signalCode === null) {
        server.kill('SIGTERM');
        const timeout = setTimeout(() => server.kill('SIGKILL'), 10_000);
        try {
          await exited;
        } finally {
          clearTimeout(timeout);
        }
      }
      backend.closeAllConnections();
      await new Promise((done) => backend.close(done));
      rmSync(parent, { recursive: true, force: true });
    }
  },
);
