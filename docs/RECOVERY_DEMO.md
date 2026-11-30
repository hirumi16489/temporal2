# Failed execution → dependency repair → UI reset

This demo shows native Temporal reset of a **closed, failed workflow**. The workflow has no intervention state, signal handler or custom retry loop. The repair command changes only a simulator JSON file. Recovery is triggered directly from the graph viewer through Temporal’s native reset API.

Each demo Activity attempt has a 15–30 second target by default. Allow about one to two minutes for the initial failure, then 15–30 seconds for the recovered configuration. The delay is asynchronous and only applied by the demo worker.

For `npm run dev:external`, enable `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the viewer and use an authorized viewer identity.

## 1. Start the local stack

```sh
npm ci
npm run dev
```

Keep it running. In another terminal, from the repository root:

```sh
npm run demo -- recovery
```

This starts a personal mailbox workflow with configuration permission denied. Prepare, provision and readiness succeed. `configureMailbox` receives a simulated 403, mapped to a non-retryable permission failure. The workflow becomes **Failed**; it is not parked or automatically retried. The command intentionally exits with status 1.

The terminal prints the **Workflow ID** and the exact **workflow-task finish event ID** to use for reset. Keep those values. It also prints the repair command.

Open http://localhost:7531 to inspect the original run: earlier steps are green and configuration is red. The viewer exposes the native reset action.

## 2. Repair only the simulated dependency

Use the exact Workflow ID printed above:

```sh
npm run demo -- repair mailbox-<printed-request-id>
```

The command changes `.data/mailbox-permissions.json` to grant configuration permission for this request. `MAILBOX_TEST_PERMISSIONS_FILE` overrides the path; the launcher and commands load `.env`. The configuration endpoint rereads the file on every call, so no simulator or worker restart is needed.

The file contains, for example:

```json
{
  "configuration": {
    "<printed-request-id>": "ALLOWED"
  }
}
```

You can edit that entry manually instead. File state is per request, not a global switch. `DENIED` makes it fail again. Entries persist through simulator restart. The file is test-only and is separate from persisted mailbox resource state. The local repair utility assumes a single operator writer.

**At this point the workflow remains Failed.** The command does not invoke Temporal, reset an execution, replay a workflow or change workflow state.

## 3. Reset and compare in the graph viewer

1. At http://localhost:7531 open the failed run.
2. Click **Reset** in the execution header.
3. The dialog suggests the Workflow Task that scheduled `configureMailbox` before the failure. Check that its numeric event ID matches the demo command output.
4. Enter a reason such as `Configuration permission repaired` and confirm.
5. The viewer opens the new run in **Compare runs**, with the failed run as its reference.

The Workflow ID stays the same and the Run ID changes. The run history shows the source and reset relationship, and lets you switch between both runs. The unified graph shows reference status under each step, including the original failed configuration and the new successful result. The earlier successful steps have dashed green reused badges. Click configuration to see the original failure and the new output in the same inspector. The standard Temporal UI at http://localhost:8233 also exposes its own native reset action.

## What actually executes

| Capability        | Before repair/reset                              | After reset                                    |
| ----------------- | ------------------------------------------------ | ---------------------------------------------- |
| Prepare           | Executes successfully                            | Recorded result reused                         |
| Provision mailbox | Executes successfully                            | Recorded result reused; no second create call  |
| Check readiness   | Executes successfully                            | Recorded result reused                         |
| Configure mailbox | Executes once and fails before applying settings | Executes again, settings and owner are applied |

Reset creates a new run using history up to the selected point. Workflow code can replay to reconstruct its state, but earlier completed activities are not called again. The recovery integration test counts actual worker invocations and simulator calls, rather than inferring this from the graph.

This is a sequential reset demonstration. The existing `demo -- failure` still demonstrates independent group-branch success alongside configuration failure. Resetting arbitrary parallel histories can also rerun activities after the chosen chronological point; this demo does not claim Step Functions-style selective redrive for every parallel layout.

## Automated evidence

`test/integration/workflow-reset.test.ts` uses a real Temporal server and production workflow bundle. It verifies a closed Failed execution, runs the actual repair command, checks persisted JSON and unchanged workflow status, invokes the same reset API used by Temporal UI, then verifies a new successful Run ID. Actual call counts remain prepare=1, provision=1, readiness=1 and configuration=2. Only `/configure` and `/owners` reach the simulator after reset.

```sh
npm run build
node --import tsx --test test/integration/workflow-reset.test.ts
```

The normal `npm run test:integration` / `npm run ci` include this test. The viewer management integration additionally invokes the reset through the HTTP viewer, checks the source-run relationship, and verifies the original run remains failed. Its Playwright scenario exercises the same reset dialog and comparison graph.
