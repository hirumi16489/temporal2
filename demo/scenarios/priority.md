# Urgent work overtakes queued bulk work

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- priority
```

## Execution

Occupies every configured bulk Activity slot at the provider boundary. Queues five priority-5 room requests, then one priority-1 request. Releases capacity and compares first Activity start times.

## What to show

Use the printed workflow-ID prefix to filter runs. Explain that priority affects waiting tasks on the same queue, not work already running. A smaller priority number is higher priority. Let this scenario run alone to avoid unaccounted queue contention.

## Timing and configuration

Several minutes; blockers self-release after 150 seconds as a safety net. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

PASS when urgent work dispatches first. For deterministic proof use the managed local server with its single task queue partition; external multi-partition servers may order differently.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/scenarios/dispatch.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
