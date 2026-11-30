import React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import StartWorkflow from '../../viewer/src/pages/StartWorkflow';
import { viewerConfig } from '../../viewer/src/api/client';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  viewerConfig.startWorkflowEnabled = false;
});

test('start form selects eligible queues and opens the run returned by Temporal', async () => {
  viewerConfig.startWorkflowEnabled = true;
  const workflowId = 'mailbox-viewer-76fe140f-b460-4ea0-91ad-8d34273c3bfa';
  const draft = {
    namespace: 'default',
    workflowId,
    workflows: [
      {
        workflowType: 'Personal',
        queues: [{ taskQueue: 'personal', default: true }],
      },
      {
        workflowType: 'Room',
        queues: [{ taskQueue: 'bulk', default: true }, { taskQueue: 'room-override' }],
      },
    ],
  };
  const fetcher = vi.fn(async (_url: string, options?: RequestInit) =>
    Response.json(
      options?.method === 'POST' ? { namespace: 'default', workflowId, runId: 'new-run' } : draft,
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  const queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/start']}>
        <Routes>
          <Route path="/start" element={<StartWorkflow />} />
          <Route path={`/workflow/default/${workflowId}/new-run`} element={<h1>Started run</h1>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.selectOptions(await screen.findByLabelText('Workflow type'), 'Room');
  const queue = screen.getByLabelText<HTMLSelectElement>('Task queue');
  expect(queue.value).toBe('bulk');
  expect([...queue.options].map((option) => option.value)).toEqual(['bulk', 'room-override']);
  await user.selectOptions(queue, 'room-override');
  expect(screen.getByLabelText<HTMLInputElement>('Workflow ID').value).toBe(workflowId);
  const input = screen.getByLabelText('JSON input', { exact: false });
  await user.type(input, 'oops');
  await user.click(screen.getByRole('button', { name: 'Start workflow' }));
  expect(screen.getByRole('alert').textContent).toBe('Enter valid JSON.');
  expect(fetcher.mock.calls).toHaveLength(1);
  await user.clear(input);
  await user.paste('{"requestId":"room-1"}');
  await user.click(screen.getByRole('button', { name: 'Start workflow' }));
  await screen.findByRole('heading', { name: 'Started run' });
  expect(JSON.parse(fetcher.mock.calls[1][1]?.body as string)).toEqual({
    workflowType: 'Room',
    workflowId,
    taskQueue: 'room-override',
    input: { requestId: 'room-1' },
  });
});
