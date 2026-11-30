import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import contracts from '../../build/backend/src/mailbox/application/contracts/index.js';
import routing from '../../build/backend/src/routing/index.js';
import fixtures from '../../build/backend/demo/src/fixtures/index.js';
import { transformEventsToGraph } from '../../viewer/src/lib/graph-transformer.ts';
import { inspectPayloads } from '../../viewer/src/lib/payloads.ts';
import { viewerFixture } from './fixture.mjs';

test(
  'ten personal parents share four batch Activities and the viewer can follow a child to its batcher',
  async () => {
    const fixture = await viewerFixture();
    try {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        ['demo/run.mjs', 'batched-personal'],
        {
          timeout: 20_000,
          env: {
            ...process.env,
            TEMPORAL_ADDRESS: fixture.env.address,
            TEMPORAL_NAMESPACE: 'default',
            MAILBOX_TEST_BACKEND_URL: 'http://127.0.0.1:' + fixture.backend.address().port,
            VIEWER_URL: fixture.viewerUrl,
          },
        },
      );
      assert.match(stdout, /10\/10 mailboxes READY/);
      for (const stage of Object.keys(contracts.MailboxBatchStages))
        assert.match(stdout, new RegExp(stage + ': 1 batch Activity calls, sizes \\[10\\]'));

      async function snapshot(path) {
        const [, , namespace, id, runId] = path.split('/');
        const response = await fetch(
          fixture.viewerUrl + '/api/workflow?' + new URLSearchParams({ namespace, id, runId }),
        );
        assert.ok(response.ok, await response.clone().text());
        return response.json();
      }
      const parentLinks = [...stdout.matchAll(/^Parent (https?:\/\/\S+)/gm)].map(
        (match) => match[1],
      );
      assert.equal(parentLinks.length, 10);
      const parent = await snapshot(new URL(parentLinks[0]).pathname);
      const graph = transformEventsToGraph(parent.events);
      const stages = graph.nodes.filter(({ data }) => data.type === 'child-workflow');
      assert.equal(stages.length, 4);
      assert.ok(stages.every(({ data }) => data.status === 'completed'));
      assert.ok(
        graph.edges.some((edge) => edge.source === stages[0].id && edge.target === stages[1].id),
      );
      const child = stages.at(-1).data.childWorkflow;
      const childRun = await snapshot(`/workflow/default/${child.workflowId}/${child.runId}`);
      const signal = childRun.events.find(
        (event) =>
          event.signalExternalWorkflowExecutionInitiatedEventAttributes?.signalName ===
          contracts.MailboxBatchSignals.ENQUEUE,
      ).signalExternalWorkflowExecutionInitiatedEventAttributes;
      const target = signal.workflowExecution;
      const shared = await snapshot(`/workflow/default/${target.workflowId}/${target.runId}`);
      const batch = transformEventsToGraph(shared.events).nodes.find(
        ({ data }) => data.label === 'configureMailboxBatch',
      );
      const inputs = inspectPayloads(batch.data.rawEvents).input[0];
      assert.equal(new Set(inputs.map((input) => input.requestId)).size, 10);
    } finally {
      await fixture.close();
    }
  },
  { timeout: 30_000 },
);

test(
  'a partial batch flushes on the timer and reports each failure separately',
  async () => {
    const fixture = await viewerFixture();
    try {
      const client = fixture.env.client;
      const { MailboxBatchStages, MailboxBatchSignals, MailboxBatchWorkflowTypes } = contracts;
      const { workflowQueue } = routing;
      const stage = MailboxBatchStages.prepare;
      const batcher = await client.workflow.start(MailboxBatchWorkflowTypes.COLLECTOR, {
        workflowId: 'mailbox-batcher-partial',
        taskQueue: workflowQueue(MailboxBatchWorkflowTypes.COLLECTOR),
        args: [{ stage: 'prepare', maxItems: 5, maxWaitMs: 750 }],
      });
      const target = { workflowId: batcher.workflowId, runId: batcher.firstExecutionRunId };
      async function runItem(input, suffix) {
        return client.workflow.execute(stage.child, {
          workflowId: 'mailbox-partial-' + suffix,
          taskQueue: workflowQueue(stage.child),
          args: [input, target],
        });
      }
      const valid = fixtures.example('PERSONAL', 'partial-valid');
      const invalid = { ...valid, identity: '' };
      const outcomes = await Promise.allSettled([
        runItem(valid, 'valid'),
        runItem(invalid, 'invalid'),
      ]);
      assert.equal(outcomes[0].status, 'fulfilled');
      assert.equal(outcomes[0].value.identity, valid.identity);
      assert.equal(outcomes[1].status, 'rejected');
      assert.equal(outcomes[1].reason.cause.type, 'MailboxBatchItemFailed');
      await batcher.signal(MailboxBatchSignals.DRAIN);
      assert.deepEqual(await batcher.result(), {
        stage: 'prepare',
        batchSizes: [2],
        failedItems: 1,
      });
    } finally {
      await fixture.close();
    }
  },
  { timeout: 12_000 },
);
