# Repair a dependency and reset a failed run

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- recovery
```

## Execution

A PERSONAL workflow closes FAILED at configureMailbox due to a JSON-backed denied permission. Repair updates dependency state only; the viewer Reset action creates a new run from before configuration.

## What to show

Run the printed repair command, then use Reset on the failed graph and keep the suggested configuration reset point. Compare runs: prepare/provision/readiness have dashed green reused badges; only configuration executes again. Open the source Failed run through Run history.

## Timing and configuration

Initial run about 1–2 minutes; recovered configuration target 15–30 seconds. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

Initial command intentionally exits 1. After repair and reset, the new run becomes READY and the original remains FAILED.

See the [complete repair/reset walkthrough](../../docs/RECOVERY_DEMO.md). Never reset before repairing the dependency.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/scenarios/repair.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
