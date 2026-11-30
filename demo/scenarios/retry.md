# Transient failure with Activity retries

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- retry
```

## Execution

The provider returns a transient provisioning error on attempts 1 and 2. Temporal retries provisionMailbox and attempt 3 succeeds. Prepare is not executed again.

## What to show

Watch provisioning stay orange/blue with retry/attempt indicators, then green. The delay between attempts is 1 second then 2 seconds; viewer snapshots every two seconds can miss a short backoff, but attempt counts and failures remain inspectable.

## Timing and configuration

Six total attempts, roughly 1.5–3 minutes plus backoff. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

READY after two retryable provisioning failures.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/scenarios/main.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
