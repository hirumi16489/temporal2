# Two tabs, shared Activity implementations

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- shared-activities
```

## Execution

Starts a ROOM and a GROUP workflow together. Both use the same bulk queue and the same prepare/provision/readiness/configuration Activity code; GROUP also creates a distribution group.

## What to show

Open the two printed direct links in separate tabs. Compare the same named capability on both graphs and its distinct input/output. They consume the same two-slot bulk pool and may queue behind one another. Each call is a separate Activity Task; the workflows do not await one common result. For true shared batch work, see batched-personal.

## Timing and configuration

Usually 2–3 minutes as nine Activity attempts share two slots. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

Both runs reach READY; no injected failure.

For a distinct isolation comparison, run `personal` and `room` together: their common Activity sources are deployed on different pools, so bulk cannot consume interactive slots.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/scenarios/shared-activities.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
