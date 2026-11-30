import { test, expect } from '@playwright/test';
import contracts from '../../build/backend/src/mailbox/application/contracts/index.js';
import routing from '../../build/backend/src/routing/index.js';
import fixtures from '../../build/backend/demo/src/fixtures/index.js';
import { viewerFixture } from '../viewer/fixture.mjs';
import { defineSearchAttributeKey, SearchAttributeType } from '@temporalio/common';

const { WorkflowTypes } = contracts;
const { workflowQueue } = routing;
const { example } = fixtures;
test('browser follows real execution, pauses/resumes, updates selected activity payloads and stops polling when closed', async ({
  page,
}, testInfo) => {
  let releaseProvision;
  const provisionGate = new Promise((done) => {
    releaseProvision = done;
  });
  const fixture = await viewerFixture({
    hooks: {
      async beforeOperation({ path }) {
        if (path === '/mailboxes') await provisionGate;
      },
    },
  });
  const { env, viewerUrl } = fixture;
  try {
    const input = example('GROUP', 'browser-live');
    fixture.backend.setScenario(input.requestId, {
      propagationMs: 6000,
      latencyMs: 1600,
      failProvisionAttempts: 1,
    });
    const handle = await env.client.workflow.start(WorkflowTypes.GROUP, {
      args: [input],
      taskQueue: workflowQueue(WorkflowTypes.GROUP),
      workflowId: 'mailbox-' + input.requestId,
    });
    let requests = 0;
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (request.url().includes('/api/workflow?')) requests++;
    });
    await page.goto(viewerUrl);
    await expect(page.getByText(handle.workflowId, { exact: true })).toBeVisible();
    await page.getByText(handle.workflowId, { exact: true }).click();
    await expect(page.getByTestId('workflow-status')).toHaveText('RUNNING');
    await expect(page.locator('.react-flow__node')).toHaveCount(7);
    const provision = page.getByTestId('rf__node-provision');
    await expect(provision).toBeVisible();
    await expect(provision.locator('.execution-spinner')).toHaveCSS(
      'animation-name',
      'execution-rotate',
    );
    await provision.click();
    await expect(page.getByTestId('node-details')).toContainText('browser-live@example.invalid');
    await expect(page.getByTestId('node-details')).toContainText('Waiting for completion');
    releaseProvision();
    await expect(page.getByTestId('node-details')).toContainText('CREATED');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('button', { name: 'Pause live' }).click();
    await page.waitForTimeout(350);
    const paused = requests;
    await page.waitForTimeout(2400);
    expect(requests).toBe(paused);
    await page.getByRole('button', { name: 'Resume live' }).click();
    await expect(page.getByTestId('workflow-status')).toHaveText('COMPLETED');
    expect((await handle.result()).status).toBe('READY');
    const configuration = page.getByTestId('rf__node-configure');
    const group = page.getByTestId('rf__node-group');
    await expect(configuration).toBeVisible();
    await expect(group).toBeVisible();
    const configurationId = await configuration.getAttribute('data-id'),
      groupId = await group.getAttribute('data-id');
    await expect(page.locator(`[data-id="e-${configurationId}-${groupId}"]`)).toHaveCount(0);
    await configuration.click();
    await expect(page.getByTestId('node-details')).toContainText('demo-owner');
    await expect(page.getByTestId('node-details')).toContainText('CONFIGURED');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.locator('.react-flow__node')).toHaveCount(7);
    const completed = requests;
    await page.waitForTimeout(4500);
    expect(requests).toBe(completed);
    expect(errors).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath('completed-graph.png'), fullPage: true });
    // Read-only viewer does not expose mutation endpoints.
    expect((await page.request.post(viewerUrl + '/api/workflow')).status()).toBe(405);
  } finally {
    releaseProvision();
    await fixture.close();
  }
});

test('browser resets a failed run, compares the retained steps and filters by search metadata', async ({
  page,
}, testInfo) => {
  const domain = defineSearchAttributeKey('BusinessDomain', SearchAttributeType.KEYWORD);
  const fixture = await viewerFixture({ writeActions: true, searchAttributes: [domain] });
  const { env, backend, viewerUrl } = fixture;
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    const input = example('PERSONAL', 'browser-reset');
    backend.setScenario(input.requestId, {
      latencyMs: 50,
      propagationMs: 0,
      failConfiguration: true,
    });
    const failed = await env.client.workflow.start(WorkflowTypes.PERSONAL, {
      args: [input],
      workflowId: 'mailbox-' + input.requestId,
      taskQueue: workflowQueue(WorkflowTypes.PERSONAL),
      typedSearchAttributes: [{ key: domain, value: 'Messaging' }],
      memo: { RequestRef: 'Browser reset demo' },
    });
    await expect(failed.result()).rejects.toThrow();
    await page.goto(viewerUrl);
    await expect(page.getByText(failed.workflowId, { exact: true })).toBeVisible();
    await page.getByLabel('Group by', { exact: true }).selectOption('attribute');
    await page.getByLabel('Group by search attribute').selectOption('BusinessDomain');
    await expect(page.getByLabel('Group by search attribute')).toHaveValue('BusinessDomain');
    await expect(page.locator('.viewer-group-heading')).toContainText('Messaging');
    await page.getByText(failed.workflowId, { exact: true }).click();
    await expect(page.getByTestId('workflow-status')).toHaveText('FAILED');
    await page.getByRole('tab', { name: 'Metadata' }).click();
    await expect(page.getByText('Browser reset demo', { exact: true })).toBeVisible();
    await expect(page.getByText('Messaging', { exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Activities' }).click();
    await expect(page.getByRole('button', { name: 'configureMailbox', exact: true })).toBeVisible();
    await page.getByRole('tab', { name: 'Workflow', exact: true }).click();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Reset workflow' });
    await expect(dialog.getByRole('combobox', { name: 'Reset point' })).toContainText(
      'Before configureMailbox (suggested)',
    );
    await dialog.getByLabel('Reason').fill('Permission repaired');
    backend.setScenario(input.requestId, {
      latencyMs: 50,
      propagationMs: 0,
      failConfiguration: false,
    });
    await dialog.getByRole('button', { name: 'Reset workflow' }).click();
    await expect(page).toHaveURL(new RegExp('compare=' + failed.firstExecutionRunId));
    await expect(page.getByRole('tab', { name: 'Compare runs' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('workflow-status')).toHaveText('COMPLETED');
    await expect(page.locator('.viewer-run-card')).toHaveCount(2);
    await expect(page.getByText('3 reused steps in selected run')).toBeVisible();
    const configure = page.getByTestId('rf__node-configure');
    await expect(configure).toContainText('Reference run');
    await expect(configure).toContainText('Failed');
    await expect(configure).toContainText('Succeeded');
    await page.screenshot({ path: testInfo.outputPath('run-comparison.png'), fullPage: true });
    await configure.click();
    await expect(page.getByTestId('node-details')).toContainText('CONFIGURED');
    await expect(page.getByTestId('reference-node-details')).toContainText('PermissionDenied');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Compare with source' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await fixture.close();
  }
});
