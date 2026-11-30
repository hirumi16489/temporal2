# Permanent failure with successful sibling branch

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- failure
```

## Execution

A GROUP workflow runs both post-readiness branches. Configuration gets a permission error mapped to non-retryable PermissionDenied; distribution-group creation succeeds independently.

## What to show

Show one red configuration node and one green group node. The workflow awaits both branches before reporting failure. This command deliberately exits with status 1.

## Timing and configuration

About 1–2 minutes with free bulk slots. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

FAILED. This scenario uses an in-memory fault; use recovery for the supported JSON-repair walkthrough.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `src/mailbox/workflows/group.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
