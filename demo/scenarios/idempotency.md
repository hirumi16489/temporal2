# Lost response after configuration commit

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- idempotency
```

## Execution

The provider applies configuration, then returns a transient error on the first attempt. The repeated configuration request converges on the same desired state.

## What to show

Select configuration to inspect its failed attempt and successful result. Show simulator state at GET /state: configuration was committed before the error. This is safe re-execution after an uncertain result, not a skipped Activity.

## Timing and configuration

Five attempts, roughly 1.25–2.5 minutes plus backoff. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

READY after configuration retry; one logical resource.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/simulator/server.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
