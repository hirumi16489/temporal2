import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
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

test(
  'native Temporal authorizer enforces certificate-based workflow rules',
  { timeout: 120_000 },
  async () => {
    const parent = mkdtempSync(join(tmpdir(), 'mailbox-mtls-'));
    const directory = join(parent, 'pki');
    const backend = simulator.createMailboxTestServer();
    let server,
      exited,
      connection,
      observer,
      logs = '';
    try {
      security.createSecurityCertificates(directory, 'default');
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
      const workers = [];
      for (const name of ['latency-sensitive-requests', 'bulk']) {
        const activities = adapters.createTestMailboxActivities(
          options.children.MAILBOX_TEST_BACKEND_URL,
          catalog.workerDefinition(name).taskQueue,
        );
        workers.push(await runtime.createWorker(connection, 'default', name, activities));
      }
      const runs = await workers[0].runUntil(() =>
        workers[1].runUntil(() =>
          security.runSecurityMatrix(directory, options.address, 'default'),
        ),
      );
      assert.equal(runs.length, 2);
      const snapshot = await fetch(options.children.MAILBOX_TEST_BACKEND_URL + '/state').then(
        (response) => response.json(),
      );
      assert.equal(Object.keys(snapshot.mailboxes).length, 2);

      observer = await security.connectSecurityClient(directory, 'reader', options.address);
      const client = new Client({ connection: observer, namespace: 'default' });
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
      await observer?.close();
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
