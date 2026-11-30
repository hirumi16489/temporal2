# Parent with parallel room children

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- child-workflows
```

## Execution

A room-set parent starts Paris and Lyon room Child Workflows and awaits both results. Each child performs the normal four room capabilities.

## What to show

Open the parent URL, select a child, and use Open child run. Open parent run returns to the parent. Two children can be active while their Activity Tasks share the two bulk slots.

## Timing and configuration

About 1–2 minutes without competing bulk work. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

Parent returns both room results.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `src/mailbox/workflows/room-set.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
