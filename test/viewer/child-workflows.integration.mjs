import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import contracts from '../../build/backend/src/mailbox/application/contracts/index.js';
import fixtures from '../../build/backend/demo/src/fixtures/index.js';
import { transformEventsToGraph } from '../../viewer/src/lib/graph-transformer.ts';
import { inspectPayloads } from '../../viewer/src/lib/payloads.ts';
import { viewerFixture } from './fixture.mjs';

test(
  'the viewer launches and tracks a parent with two parallel child room runs',
  async () => {
    let release;
    const gate = new Promise((done) => {
      release = done;
    });
    const fixture = await viewerFixture({
      writeActions: true,
      hooks: {
        async beforeOperation({ path }) {
          if (path === '/mailboxes') await gate;
        },
      },
    });
    async function json(path, options) {
      const response = await fetch(fixture.viewerUrl + path, options);
      assert.ok(response.ok, await response.clone().text());
      return response.json();
    }
    const snapshot = (workflowId, runId) =>
      json('/api/workflow?' + new URLSearchParams({ id: workflowId, runId, namespace: 'default' }));
    try {
      const rooms = ['child-paris', 'child-lyon'].map((id) => fixtures.example('ROOM', id));
      const draft = await json('/api/start');
      const type = contracts.RoomMailboxSetWorkflowType;
      assert.ok(draft.workflows.some((entry) => entry.workflowType === type));
      const parent = await json('/api/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workflowType: type,
          workflowId: draft.workflowId,
          input: { rooms },
        }),
      });
      let running = [];
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const { events } = await snapshot(parent.workflowId, parent.runId);
        running = transformEventsToGraph(events).nodes.filter(
          (node) => node.data.type === 'child-workflow' && node.data.status === 'running',
        );
        if (running.length === 2) break;
        await delay(75);
      }
      assert.equal(running.length, 2);
      assert.ok(running.every(({ data }) => data.childWorkflow.runId));
      const child = running[0].data.childWorkflow;
      const childHistory = (await snapshot(child.workflowId, child.runId)).events;
      assert.deepEqual(
        childHistory[0].workflowExecutionStartedEventAttributes.parentWorkflowExecution,
        {
          workflowId: parent.workflowId,
          runId: parent.runId,
        },
      );
      release();
      const handle = fixture.env.client.workflow.getHandle(parent.workflowId, parent.runId);
      assert.deepEqual(
        await handle.result(),
        rooms.map(({ identity }) => ({ identity, status: 'READY' })),
      );
      const { events } = await snapshot(parent.workflowId, parent.runId);
      const graph = transformEventsToGraph(events);
      const completed = graph.nodes.filter(({ data }) => data.type === 'child-workflow');
      assert.equal(completed.length, 2);
      for (const node of completed) {
        assert.equal(node.data.status, 'completed');
        assert.equal(inspectPayloads(node.data.rawEvents).output[0].status, 'READY');
        assert.ok(
          graph.edges.some((edge) => edge.source === 'workflow' && edge.target === node.id),
        );
        assert.ok(
          graph.edges.some((edge) => edge.source === node.id && edge.target === 'workflow-end'),
        );
      }
    } finally {
      release();
      await fixture.close();
    }
  },
  { timeout: 30_000 },
);
