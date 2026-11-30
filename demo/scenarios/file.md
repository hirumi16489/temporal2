# Public JSON request examples

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- file examples/room.json
```

## Execution

Reads a public ProvisioningRequest JSON and starts the matching workflow. examples/personal.json, room.json and group.json cover all three base workflows.

## What to show

Inspect the file, submit it, then inspect the same payload in the graph. Use npm run demo -- request start examples/room.json to submit without waiting for completion, and npm run demo -- status <workflow-id> to query status.

## Timing and configuration

About 1–2 minutes for a base request. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

READY for valid input. Example IDs are fixed: change requestId AND identity (and group identity where relevant) before repeating to create independent resources.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/client/main.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
