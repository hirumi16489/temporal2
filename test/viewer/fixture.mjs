import { once } from 'node:events';
import { createServer } from 'node:net';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import runtime from '../../build/backend/src/platform/worker-runtime/registration.js';
import catalog from '../../build/backend/workers/catalog.js';
import routing from '../../build/backend/src/routing/index.js';
import adapters from '../../build/backend/demo/src/adapters/index.js';
import simulator from '../../build/backend/demo/src/simulator/index.js';
import { createViewerServer } from '../../viewer/server-lib.mjs';

const { createMailboxTestServer } = simulator;

export async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((done) => server.close(done));
  return port;
}
export async function viewerFixture({
  hooks,
  viewerPort = 0,
  writeActions = false,
  searchAttributes = [],
} = {}) {
  const uiPort = await freePort();
  const env = await TestWorkflowEnvironment.createLocal({
    server: { uiPort, ui: true, searchAttributes },
  });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${uiPort}/api/v1/namespaces/default`)).ok) break;
    } catch {
      /* UI may still be starting. */
    }
    if (i === 99) {
      await env.teardown();
      throw new Error('Temporal UI not ready');
    }
    await new Promise((done) => setTimeout(done, 100));
  }
  const backend = createMailboxTestServer(undefined, hooks);
  backend.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  const backendUrl = 'http://127.0.0.1:' + backend.address().port;
  const viewer = createViewerServer({
    endpoint: `http://127.0.0.1:${uiPort}`,
    writeActions,
    startCatalog: routing.workflowStartCatalog(),
  });
  viewer.listen(viewerPort, '127.0.0.1');
  await once(viewer, 'listening');
  const viewerUrl = 'http://127.0.0.1:' + viewer.address().port;
  const workers = [],
    running = [];
  async function close() {
    for (const worker of workers) worker.shutdown();
    await Promise.allSettled(running);
    viewer.closeAllConnections();
    await new Promise((done) => viewer.close(done));
    backend.closeAllConnections();
    await new Promise((done) => backend.close(done));
    await env.teardown();
  }
  try {
    for (const profile of ['latency-sensitive-requests', 'bulk'])
      workers.push(
        await runtime.createWorker(
          env.nativeConnection,
          'default',
          profile,
          adapters.createTestMailboxActivities(
            backendUrl,
            catalog.workerDefinition(profile).taskQueue,
          ),
        ),
      );
    for (const worker of workers) running.push(worker.run());
    return { env, backend, viewer, viewerUrl, close };
  } catch (error) {
    await close();
    throw error;
  }
}
