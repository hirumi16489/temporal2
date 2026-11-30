# Scenarios

Start the stack from the repository root with `npm run dev`. In a second terminal, use `npm run demo -- <scenario> [args]`. Search for the printed Workflow ID in the [viewer](http://localhost:7531).

| Scenario                    | What to observe                                                                                                                                 |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `personal`, `room`, `group` | Different business workflows reuse the same set of activities. Group has parallel configuration and distribution-group branches.                |
| `retry`                     | Provisioning retries a transient fault while previously completed activities remain complete.                                                   |
| `idempotency`               | The provider commits a change, the response is lost, and a retry converges on the same result.                                                  |
| `failure`                   | Configuration fails permanently while the independent group branch succeeds.                                                                    |
| `isolation`                 | A personal request completes while the bulk worker pool works through a room burst. Compare the queues and the simulator's peak calls per pool. |
| `batch 10`                  | Multiple executions compete for the configured worker capacity.                                                                                 |
| `recovery`                  | Repair a provider dependency, then use Temporal Reset to re-execute configuration. Follow the [recovery walkthrough](../docs/RECOVERY_DEMO.md). |
| `viewer`                    | Watch propagation waits, a transient retry, and activity input/output in the graph.                                                             |
| `file examples/room.json`   | Submit a request from the public input contract.                                                                                                |

For the native Temporal security demo, build with `npm run build:temporal-server`, generate credentials with `npm run demo -- security setup`, and start `npm run dev:security`. In another terminal run `npm run demo -- security`. The demo uses Go and OpenSSL. [mTLS walkthrough](../docs/MTLS_DEMO.md)

## Where to change a scenario

| Location                             | Responsibility                                                                                                   |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `run.mjs`                            | Dispatches scenario and manual commands. Run `npm run demo -- help` for the list.                                |
| `src/scenarios/`                     | Workload generation, scenario input, and permission repair.                                                      |
| `src/simulator/` and `src/adapters/` | Mock provider server, injected faults, and adapter implementations used by the local activity worker.            |
| `src/runtime/worker.ts`              | Binds those adapters to the same services, handlers, and worker registration used by the production entry point. |
| `src/fixtures/`                      | Shared requests and setup helpers used by scenarios and automated tests.                                         |

Run a single mock process with `npm run demo -- start-simulator` or `npm run demo -- start-worker latency-sensitive-requests`. Once the app and harness builds exist, `npm run demo -- request start examples/room.json` submits a request using the public workflow interface, and `npm run demo -- status <workflow-id>` queries it.
