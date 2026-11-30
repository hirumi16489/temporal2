import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { WorkflowTypes } from '../../src/mailbox/application/contracts/index';
import { workflowQueue } from '../../src/routing/index';
import { configureScenario, example } from '../../demo/src/fixtures/index';

test(
  'dev launcher routes both pools, exports labelled worker metrics and shuts down cleanly',
  { timeout: 120_000 },
  async () => {
    const reservation = createServer();
    reservation.listen(0, '127.0.0.1');
    await once(reservation, 'listening');
    const port = (reservation.address() as any).port;
    await new Promise<void>((resolve) => reservation.close(() => resolve()));
    const viewerReservation = createServer();
    viewerReservation.listen(0, '127.0.0.1');
    await once(viewerReservation, 'listening');
    const viewerPort = (viewerReservation.address() as any).port;
    await new Promise<void>((resolve) => viewerReservation.close(() => resolve()));
    const directory = await mkdtemp(join(tmpdir(), 'mailbox-dev-test-'));
    const env = await TestWorkflowEnvironment.createLocal();
    const metricPayloads: Buffer[] = [];
    const receiver = createHttpServer(async (request, response) => {
      if (request.method !== 'POST' || request.url !== '/v1/metrics') {
        response.writeHead(404).end();
        return;
      }
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      metricPayloads.push(Buffer.concat(chunks));
      response.writeHead(200, { 'Content-Type': 'application/x-protobuf' }).end();
    });
    receiver.listen(0, '127.0.0.1');
    await once(receiver, 'listening');
    const receiverAddress = receiver.address();
    assert.ok(receiverAddress && typeof receiverAddress === 'object');
    const workerEnv = { ...process.env };
    delete workerEnv.OTEL_EXPORTER_OTLP_ENDPOINT;
    const runner = spawn(process.execPath, ['scripts/dev.mjs', '--external-temporal'], {
      env: {
        ...workerEnv,
        DEMO_PACING_PROFILE: 'fast',
        DEMO_ACTIVITY_MIN_MS: '0',
        DEMO_ACTIVITY_MAX_MS: '0',
        TEMPORAL_ADDRESS: env.address,
        TEMPORAL_METRICS_OTLP_HTTP_URL: `http://127.0.0.1:${receiverAddress.port}/v1/metrics`,
        WORKFLOW_TASK_CONCURRENCY: '8',
        MAILBOX_TEST_PORT: String(port),
        MAILBOX_TEST_BACKEND_URL: `http://127.0.0.1:${port}`,
        MAILBOX_TEST_STATE_FILE: join(directory, 'state.json'),
        VIEWER_PORT: String(viewerPort),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    runner.stdout.on('data', (data) => {
      logs += data;
    });
    runner.stderr.on('data', (data) => {
      logs += data;
    });
    const exited = new Promise<number | null>((resolve) => runner.once('exit', resolve));
    async function waitUntil(predicate: () => boolean) {
      const deadline = Date.now() + 40_000;
      while (!predicate()) {
        if (runner.exitCode !== null || Date.now() > deadline)
          throw new Error('Dev runner readiness failed:\n' + logs);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    try {
      await waitUntil(() => (logs.match(/Worker ready/g) ?? []).length >= 2);
      const first = example('PERSONAL', 'dev-first');
      await configureScenario('http://127.0.0.1:' + port, first.requestId, {
        latencyMs: 0,
        propagationMs: 0,
      });
      const result = await env.client.workflow.execute(WorkflowTypes.PERSONAL, {
        args: [first],
        taskQueue: workflowQueue(WorkflowTypes.PERSONAL),
        workflowId: first.requestId,
      });
      assert.equal(result.status, 'READY');
      await waitUntil(() => logs.includes('Mailbox capability executing'));
      assert.doesNotMatch(logs, /taskToken:/);
      assert.match(
        logs,
        /Worker ready .*"worker":"latency-sensitive-requests".*"workflowSlots":8.*"activitySlots":4/,
      );
      assert.match(logs, /Worker ready .*"worker":"bulk".*"workflowSlots":8.*"activitySlots":2/);
      await waitUntil(
        () =>
          metricPayloads.some(
            (payload) =>
              payload.includes('temporal_activity_execution_latency') &&
              payload.includes('worker_deployment') &&
              payload.includes('latency-sensitive-requests') &&
              payload.includes('worker_instance'),
          ) &&
          metricPayloads.some((payload) =>
            payload.includes('temporal_workflow_task_execution_latency'),
          ),
      );
      const second = example('ROOM', 'dev-second');
      await configureScenario('http://127.0.0.1:' + port, second.requestId, {
        latencyMs: 0,
        propagationMs: 0,
      });
      assert.equal(
        (
          await env.client.workflow.execute(WorkflowTypes.ROOM, {
            args: [second],
            taskQueue: workflowQueue(WorkflowTypes.ROOM),
            workflowId: second.requestId,
          })
        ).status,
        'READY',
      );
      runner.kill('SIGTERM');
      assert.equal(await exited, 0);
    } finally {
      runner.kill('SIGTERM');
      const timeout = setTimeout(() => runner.kill('SIGKILL'), 15_000);
      timeout.unref();
      await exited;
      clearTimeout(timeout);
      await new Promise<void>((resolve) => receiver.close(() => resolve()));
      await env.teardown();
      await rm(directory, { recursive: true });
    }
  },
);
