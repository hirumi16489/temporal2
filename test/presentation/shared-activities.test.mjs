import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../../', import.meta.url));
const fromRepo = createRequire(root + '/package.json');
const { TestWorkflowEnvironment } = fromRepo('@temporalio/testing');
const { createMailboxTestServer } = fromRepo('./build/backend/demo/src/simulator/index.js');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
test(
  'two workflow types share a worker and complete real 15-second Activity attempts',
  { timeout: 180_000 },
  async () => {
    let env, worker, command;
    const backend = createMailboxTestServer();
    let workerLog = '',
      output = '';
    try {
      env = await TestWorkflowEnvironment.createLocal();
      backend.listen(0, '127.0.0.1');
      await once(backend, 'listening');
      const runtimeEnv = {
        ...process.env,
        TEMPORAL_ADDRESS: env.address,
        TEMPORAL_NAMESPACE: 'default',
        MAILBOX_TEST_BACKEND_URL: 'http://127.0.0.1:' + backend.address().port,
        DEMO_PACING_PROFILE: 'presentation',
        DEMO_ACTIVITY_MIN_MS: '15000',
        DEMO_ACTIVITY_MAX_MS: '15000',
      };
      worker = spawn(process.execPath, ['build/backend/demo/src/runtime/worker.js', 'bulk'], {
        cwd: root,
        env: runtimeEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      worker.stdout.on('data', (x) => (workerLog += x));
      worker.stderr.on('data', (x) => (workerLog += x));
      for (let n = 0; !workerLog.includes('Worker ready'); n++) {
        if (n > 200 || worker.exitCode !== null) throw Error(workerLog);
        await delay(100);
      }
      console.log('Demo worker ready with real 15-second attempt pacing');
      command = spawn(process.execPath, ['demo/run.mjs', 'shared-activities'], {
        cwd: root,
        env: runtimeEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const closed = once(command, 'exit');
      command.stdout.on('data', (x) => {
        output += x;
        process.stdout.write(x);
      });
      command.stderr.on('data', (x) => {
        output += x;
        process.stdout.write(x);
      });
      for (let n = 0; !output.includes('Each invocation'); n++) {
        if (n > 100 || command.exitCode !== null) throw Error(output);
        await delay(100);
      }
      const ids = [...output.matchAll(/\/workflow\/default\/([^/\s]+)\/[^\s]+/g)].map((x) =>
        decodeURIComponent(x[1]),
      );
      assert.equal(ids.length, 2);
      await delay(1500);
      const descriptions = await Promise.all(
        ids.map((id) => env.client.workflow.getHandle(id).describe()),
      );
      for (const desc of descriptions)
        assert(
          desc.raw.pendingActivities.some(
            (x) => x.activityType.name === 'prepareMailboxProvisioning' && x.state === 2,
          ),
        );
      console.log(
        'PASS both workflows concurrently running the same prepare Activity type on the bulk worker',
      );
      const [code] = await closed;
      assert.equal(code, 0, output);
      for (const id of ids) {
        const handle = env.client.workflow.getHandle(id);
        assert.equal((await handle.result()).status, 'READY');
        const hist = await handle.fetchHistory();
        const seconds = (stamp) => Number(stamp.seconds) + (stamp.nanos || 0) / 1e9;
        const starts = new Map();
        let count = 0;
        for (const event of hist.events) {
          if (event.activityTaskStartedEventAttributes)
            starts.set(
              String(event.activityTaskStartedEventAttributes.scheduledEventId),
              seconds(event.eventTime),
            );
          if (event.activityTaskCompletedEventAttributes) {
            const elapsed =
              seconds(event.eventTime) -
              starts.get(String(event.activityTaskCompletedEventAttributes.scheduledEventId));
            assert(elapsed >= 14.8, 'Activity completed too soon: ' + elapsed);
            count++;
          }
        }
        assert(count >= 4);
        console.log('PASS', id, count, 'completed Activities each recorded >=14.8 seconds');
      }
    } finally {
      if (command && command.exitCode === null) command.kill('SIGTERM');
      if (worker && worker.exitCode === null) {
        const closed = once(worker, 'exit');
        worker.kill('SIGTERM');
        await closed;
      }
      backend.closeAllConnections();
      if (backend.listening) await new Promise((done) => backend.close(done));
      if (env) await env.teardown();
    }
  },
);
