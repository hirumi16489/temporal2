# Parallel group mailbox branches

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- group
```

## Execution

Prepare → provision → readiness check, then configureMailbox and provisionMailboxDistributionGroup are both scheduled and awaited with Promise.allSettled.

## What to show

After readiness, both branch nodes can spin simultaneously when both bulk slots are available. They turn green independently. This parallelism assumes the real business capabilities are independent.

## Timing and configuration

About 1–2 minutes with two free bulk slots; longer under contention. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

Both branches succeed; READY.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `src/mailbox/workflows/group.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
