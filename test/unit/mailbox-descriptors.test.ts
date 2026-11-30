import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkflowDiagrams } from '../../src/mailbox/presentation/workflow-descriptors';
import { MailboxActivityNames, WorkflowTypes } from '../../src/mailbox/application/contracts/index';
import { createDiagramRegistry } from '../../src/platform/visualization/index';
import * as workflows from '../../src/mailbox/workflows/index';

test('all mailbox descriptors use registered workflow exports and activity wire names', () => {
  const registry = createDiagramRegistry(WorkflowDiagrams);
  assert.deepEqual(Object.keys(registry).sort(), Object.values(WorkflowTypes).sort());
  const names = new Set<string>(Object.values(MailboxActivityNames));
  for (const [name, diagram] of Object.entries(registry)) {
    assert.equal(typeof workflows[name as keyof typeof workflows], 'function');
    for (const step of diagram.steps)
      for (const activity of step.activityTypes) assert.ok(names.has(activity), activity);
    const availability = diagram.steps.find((step) => step.id === 'availability');
    assert.equal(availability?.completionField, 'ready');
  }
});
