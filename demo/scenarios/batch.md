# Many independent requests with bounded capacity

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- batch 10
```

## Execution

Submits ten normal PERSONAL workflows; their individual Activity Tasks contend for the interactive pool (four slots by default). This is a workload burst, not provider batching.

## What to show

Open several runs to show Queued versus Running. Compare workers/latency-sensitive-requests/worker.json with queue wait and active tasks. Each request still gets its own four capabilities.

## Timing and configuration

Around 3–5 minutes for ten requests, potentially longer with other work. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

All requests READY. Optional count must be an integer from 1 to 1000; large values are intentionally slower.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/scenarios/main.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
