# Personal capacity while bulk is saturated

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- isolation
```

## Execution

Holds every bulk Activity slot with room provisioning calls. Starts a personal workflow on the separate interactive worker pool and verifies it completes before releasing bulk work.

## What to show

Open a blocked room run and the personal run in two tabs using the printed prefix. Bulk provisioning remains blue while personal steps finish. Same reusable implementation, distinct queues and worker slots.

## Timing and configuration

Personal about 1–2 minutes after bulk saturation; allow several minutes for full cleanup. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

PASS when personal reaches READY while all bulk provisioning tasks are still started. Run with worker settings matching workers/*/worker.json.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/scenarios/dispatch.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
