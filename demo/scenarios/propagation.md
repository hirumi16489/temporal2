# Availability propagation and durable waiting

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- propagation
```

## Execution

Creates a personal mailbox whose provider record becomes available after 60 seconds. The workflow performs bounded checkMailboxReadiness Activities separated by durable two-second timers when needed.

## What to show

The fixed graph keeps a single readiness capability while its check count changes. Inspect the event trace for timer events. A timer releases the worker; it is different from the simulated slow Activity, which occupies an Activity slot.

## Timing and configuration

About 2–3 minutes; the number of checks depends on pacing. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

No failure; READY after the provider reports available.

Normal scripted scenarios use zero propagation so one readiness check suffices. This scenario deliberately overrides propagation to 60 seconds. File/manual/security requests retain the simulator default unless explicitly configured.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `src/mailbox/workflows/shared.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
