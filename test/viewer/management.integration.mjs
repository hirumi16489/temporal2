import { test } from 'node:test';
import assert from 'node:assert/strict';
import routing from '../../build/backend/src/routing/index.js';
import contracts from '../../build/backend/src/mailbox/application/contracts/index.js';
import fixtures from '../../build/backend/demo/src/fixtures/index.js';
import { viewerFixture } from './fixture.mjs';
import { defineSearchAttributeKey, SearchAttributeType } from '@temporalio/common';
import { decodeFields } from '../../viewer/src/lib/execution.ts';
import { resetPoints } from '../../viewer/history.mjs';
import { buildFixedGraph } from '../../viewer/src/lib/fixed-graph.ts';

const { workflowQueue } = routing;
const { WorkflowTypes } = contracts;
const { example } = fixtures;
async function eventually(fn, timeout = 12_000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    const result = await fn();
    if (result) return result;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error('Condition not reached');
}
async function json(url, options) {
  const response = await fetch(url, options);
  assert.ok(response.ok, response.status + ' ' + (await response.clone().text()));
  return response.json();
}
test(
  'viewer HTTP actions and run lineage operate on native Temporal',
  { timeout: 120_000 },
  async () => {
    const releases = new Map();
    const domain = defineSearchAttributeKey('BusinessDomain', SearchAttributeType.KEYWORD);
    const fixture = await viewerFixture({
      writeActions: true,
      searchAttributes: [domain],
      hooks: {
        async beforeOperation({ path, input }) {
          if (path === '/mailboxes' && releases.has(input?.requestId))
            await releases.get(input.requestId).gate;
        },
      },
    });
    const { env, backend, viewerUrl } = fixture;
    const ns = 'default';
    const snapshot = (handle, runId = handle.firstExecutionRunId) =>
      json(
        viewerUrl +
          '/api/workflow?' +
          new URLSearchParams({ namespace: ns, id: handle.workflowId, runId }),
      );
    const action = (handle, action, details = {}) =>
      json(viewerUrl + '/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          namespace: ns,
          workflowId: handle.workflowId,
          runId: handle.firstExecutionRunId,
          action,
          reason: 'Integration test',
          ...details,
        }),
      });
    async function start(id, scenario) {
      const input = example('PERSONAL', id);
      backend.setScenario(input.requestId, { latencyMs: 0, propagationMs: 0, ...scenario });
      return env.client.workflow.start(WorkflowTypes.PERSONAL, {
        args: [input],
        workflowId: 'mailbox-' + id,
        taskQueue: workflowQueue(WorkflowTypes.PERSONAL),
        typedSearchAttributes: [{ key: domain, value: 'Messaging' }],
        memo: { BusinessDomain: 'Mailbox', RequestRef: id },
      });
    }
    function gate(id) {
      let release;
      const gate = new Promise((done) => (release = done));
      releases.set(id, { gate, release });
    }
    try {
      assert.equal((await json(viewerUrl + '/api/config')).startWorkflowEnabled, true);
      const draft = await json(viewerUrl + '/api/start');
      const launch = {
        workflowType: WorkflowTypes.ROOM,
        workflowId: draft.workflowId,
        input: example('ROOM', 'viewer-start'),
      };
      backend.setScenario(launch.input.requestId, { latencyMs: 0, propagationMs: 0 });
      const submit = (body) =>
        fetch(viewerUrl + '/api/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      assert.equal(
        (await submit({ ...launch, taskQueue: workflowQueue(WorkflowTypes.PERSONAL) })).status,
        400,
      );
      const response = await submit(launch);
      assert.ok(response.ok, await response.clone().text());
      const started = await response.json();
      assert.equal(started.workflowId, draft.workflowId);
      const launched = env.client.workflow.getHandle(started.workflowId, started.runId);
      assert.equal((await launched.result()).status, 'READY');
      const launchHistory = await launched.fetchHistory();
      const initialEvent = launchHistory.events[0].workflowExecutionStartedEventAttributes;
      assert.equal(initialEvent.taskQueue.name, workflowQueue(WorkflowTypes.ROOM));
      const repeat = await submit(launch);
      if (repeat.ok) assert.equal((await repeat.json()).runId, started.runId);
      else assert.equal(repeat.status, 409);
      const failed = await start('viewer-reset', { failConfiguration: true });
      await assert.rejects(failed.result());
      const original = await snapshot(failed);
      const point = resetPoints(original.events).find((entry) => entry.recommended);
      assert.ok(point?.activities.includes('configureMailbox'));
      assert.ok(original.description.workflowExecutionInfo.memo.fields.BusinessDomain);
      assert.deepEqual(
        decodeFields(
          original.description.workflowExecutionInfo.searchAttributes.indexedFields,
        ).find(([name]) => name === 'BusinessDomain'),
        ['BusinessDomain', 'Messaging'],
      );
      const filtered = await eventually(async () => {
        const result = await json(
          viewerUrl +
            '/api/search?' +
            new URLSearchParams({
              namespace: ns,
              query: "BusinessDomain = 'Messaging' AND ExecutionStatus = 'Failed'",
            }),
        );
        return result.executions?.find((run) => run.execution.workflowId === failed.workflowId);
      });
      assert.equal(filtered.execution.runId, failed.firstExecutionRunId);
      const invalid = await fetch(viewerUrl + '/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reset',
          namespace: ns,
          workflowId: failed.workflowId,
          runId: failed.firstExecutionRunId,
          eventId: '99999',
          reason: 'Invalid point',
        }),
      });
      assert.equal(invalid.status, 400);
      const backendUrl = 'http://127.0.0.1:' + backend.address().port;
      const before = (await json(backendUrl + '/state')).events.length;
      backend.setScenario('viewer-reset', {
        latencyMs: 0,
        propagationMs: 0,
        failConfiguration: false,
      });
      const reset = await action(failed, 'reset', { eventId: point.eventId });
      assert.notEqual(reset.runId, failed.firstExecutionRunId);
      const recovered = env.client.workflow.getHandle(failed.workflowId, reset.runId);
      assert.equal((await recovered.result()).status, 'READY');
      const after = (await json(backendUrl + '/state')).events.slice(before);
      assert.deepEqual(
        after.map((event) => event.path),
        ['/configure', '/owners'],
      );
      const current = await snapshot(failed, reset.runId);
      assert.equal(buildFixedGraph(current).nodes.filter((node) => node.data.reused).length, 3);
      assert.match((await snapshot(failed)).description.workflowExecutionInfo.status, /FAILED/);
      const list = await eventually(async () => {
        const records = await json(
          viewerUrl +
            '/api/runs?' +
            new URLSearchParams({ namespace: ns, id: failed.workflowId, runId: reset.runId }),
        );
        return records.runs.length === 2 ? records : undefined;
      });
      assert.equal(list.latestRunId, reset.runId);
      const resetRun = list.runs.find((run) => run.info.execution.runId === reset.runId);
      assert.equal(resetRun.relation.kind, 'reset');
      assert.equal(resetRun.relation.sourceRunId, failed.firstExecutionRunId);
      assert.equal(resetRun.relation.resetEventId, point.eventId);

      gate('viewer-activity');
      const pending = await start('viewer-activity', {});
      const activity = await eventually(async () => {
        const state = await snapshot(pending);
        return state.description.pendingActivities?.find(
          (activity) =>
            activity.activityType?.name === 'provisionMailbox' && /STARTED/.test(activity.state),
        );
      });
      await action(pending, 'pause-activity', { activityId: activity.activityId });
      assert.ok(
        await eventually(async () =>
          (await snapshot(pending)).description.pendingActivities?.find(
            (entry) => entry.activityId === activity.activityId && entry.paused,
          ),
        ),
      );
      await action(pending, 'unpause-activity', { activityId: activity.activityId });
      assert.ok(
        await eventually(async () =>
          (await snapshot(pending)).description.pendingActivities?.find(
            (entry) => entry.activityId === activity.activityId && !entry.paused,
          ),
        ),
      );
      await action(pending, 'reset-activity', { activityId: activity.activityId });
      releases.get('viewer-activity').release();
      assert.equal((await pending.result()).status, 'READY');

      gate('viewer-cancel');
      const canceled = await start('viewer-cancel', {});
      await eventually(
        async () => (await snapshot(canceled)).description.pendingActivities?.length,
      );
      await action(canceled, 'cancel');
      releases.get('viewer-cancel').release();
      await assert.rejects(canceled.result());
      assert.equal((await canceled.describe()).status.name, 'CANCELLED');

      gate('viewer-terminate');
      const terminated = await start('viewer-terminate', {});
      await eventually(
        async () => (await snapshot(terminated)).description.pendingActivities?.length,
      );
      await action(terminated, 'terminate');
      releases.get('viewer-terminate').release();
      await assert.rejects(terminated.result());
      assert.equal((await terminated.describe()).status.name, 'TERMINATED');
    } finally {
      for (const entry of releases.values()) entry.release();
      await fixture.close();
    }
  },
);
