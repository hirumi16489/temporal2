# Several workflows share batch Activity executions

## Run

Start `npm run dev` for a managed local Temporal instance, or `npm run dev:external`
for the Temporal endpoint configured in `.env`. Wait for both workers to report ready.
For an external server, set `VIEWER_ENABLE_WRITE_ACTIONS=true` before starting the
viewer if you need Reset or other write buttons. In another terminal:

```sh
npm run demo -- batched-personal
```

## Execution

Ten personal parents run stages through Child Workflows. Children signal one shared batcher per stage; it collects up to ten items or waits two seconds, executes a batch Activity, and replies with individual outcomes.

## What to show

Open two printed Parent links, select the same stage, then Open child run → Open shared batcher. Inspect a batch Activity input containing several requests. Unlike shared-activities, multiple parents can await results from the SAME batch execution. Batch splits are possible; show the actual sizes and call counts printed by the command.

## Timing and configuration

At least about 1–2 minutes for four paced stage batches, plus collection windows and additional batches. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

Ten READY parents and drained batchers. Provider simulation runs items sequentially inside each batch; it is not a real provider bulk endpoint.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/scenarios/batched-personal.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
