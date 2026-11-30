# Room mailbox configuration

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- room
```

## Execution

Prepare → provision → readiness check → configure. The bulk worker owns these tasks. Location and capacity are applied inside the mailbox configuration capability.

## What to show

Inspect configuration input for room.location and room.capacity. These specifics live in the room request, domain plan and configuration service/provider, without a separate Activity for every field.

## Timing and configuration

Four attempts, about 1–2 minutes. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

No injected failure; READY.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `src/mailbox/workflows/room.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
