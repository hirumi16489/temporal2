# Demo scenario inventory

The runnable demonstration harness lives in `demo/`; the mailbox domain,
application services, Activity handlers, workflow definitions, worker registrations,
and viewer remain in their normal production-oriented folders. The demo supplies
simulated outbound providers, sample payloads, faults and presentation pacing.

## Start the stack

```sh
npm run dev
```

Use `npm run dev:external` instead when the Temporal server is already running on
another machine. Configure `TEMPORAL_ADDRESS` and TLS in `.env`; keep the simulator
and its worker adapter URL reachable from each other. The ordinary viewer defaults
to http://localhost:7531; `VIEWER_URL` changes the links printed by the commands.
`TEMPORAL_UI_URL` is also the viewer HTTP API upstream, not merely a link: it must
point to a running Temporal UI backend for that server.
For externally connected viewers, set `VIEWER_ENABLE_WRITE_ACTIONS=true` if the
operator is authorized to reset/cancel executions. Start with a worker certificate
for worker processes and a viewer identity for the management viewer under mTLS.
For generic demo launchers against the fingerprint-policy server, the CLI process
also needs an identity authorized to START its requested types and queues. A worker
certificate cannot start application workflows. Set the CLI terminal's
`TEMPORAL_TLS_CLIENT_CERT_FILE` / `TEMPORAL_TLS_CLIENT_KEY_FILE` to an authorized
operator/viewer certificate, or use the dedicated `security client-a|client-b`
commands with their restricted workflow types. Keep worker processes on worker
credentials. The graph viewer authenticates through its Temporal UI backend, which
needs the viewer certificate; see `config/security/viewer-ui.env.example`.
The local security scenario has its own setup and viewer, documented below.
Remote configuration templates are documented in
[remote deployment](../docs/REMOTE_SECURITY_CONFIG.md).

In a second terminal run `npm run demo -- <scenario>`. Normal scenarios print direct
graph links before awaiting results. Priority/isolation print a searchable ID prefix.
Do not run heavy batch or priority demonstrations alongside a parallelism proof:
other executions legitimately consume slots and may make a branch queue.

## Activity pacing

Presentation is the default profile in `demo/config/pacing.json`:

```dotenv
DEMO_PACING_PROFILE=presentation
# Optional overrides, integers from 0 to 30000 and MIN <= MAX:
# DEMO_ACTIVITY_MIN_MS=15000
# DEMO_ACTIVITY_MAX_MS=30000
```

Every demo-worker Activity attempt independently chooses a target of **15–30
seconds**, including successful attempts and failed attempts before retries.
The wrapper subtracts elapsed provider time and awaits a cancellable Temporal
Activity SDK timer for the remainder. It does not busy-wait or block the Node event
loop. It DOES keep the Activity slot occupied, which makes queue contention real.
A batch is paced once per batch Activity, not once per item or inner service call.
Provider calls that already exceed the target are not shortened.

`DEMO_PACING_PROFILE=fast` disables padding for quick manual checks. Explicit MIN
and MAX environment overrides take precedence over either profile. Restart workers
after changing `.env`. Existing running attempts retain the old selected target.
Automated tests bind unpaced test activities; the dev-runner test explicitly uses
fast pacing. Production worker entrypoints do not import the pacing wrapper.

`latencyMs` is additional simulator delay per HTTP provider call. `propagationMs`
is the delay between creation and provider availability; it can cause repeated
readiness checks and durable workflow timers. These controls are configured through
`configureScenario` in the harness, not added to public mailbox request contracts.
Most scripted examples set propagation to zero for a predictable one-check flow;
`propagation` deliberately sets it to 60 seconds. Recovery uses 1500 ms per provider
call, but the Activity-level target still lasts 15–30 seconds. Batching uses 50 ms
per item so it does not multiply the presentation delay by ten.

Normal and batch Activity options allow three minutes per attempt and fifteen
minutes including queueing/retries. Those options live in the workflow code and
apply to production too; tune them to actual provider SLAs before deployment.
Priority/isolation holds have a 150-second safety release, below the attempt timeout
and above a personal workflow's four maximum 30-second Activity targets. Dispatch
observation waits allow 120 seconds for paced preparation/slot handoff. Queue wait
or a hold can make an Activity longer than the ordinary presentation range.

## Runnable scenarios

| Command after `npm run demo --` | Walkthrough                                                                        |
| ------------------------------- | ---------------------------------------------------------------------------------- |
| `personal`                      | [Sequential personal mailbox](scenarios/personal.md)                               |
| `room`                          | [Room mailbox configuration](scenarios/room.md)                                    |
| `group`                         | [Parallel group mailbox branches](scenarios/group.md)                              |
| `child-workflows`               | [Parent with parallel room children](scenarios/child-workflows.md)                 |
| `shared-activities`             | [Two tabs, shared Activity implementations](scenarios/shared-activities.md)        |
| `propagation`                   | [Availability propagation and durable waiting](scenarios/propagation.md)           |
| `retry`                         | [Transient failure with Activity retries](scenarios/retry.md)                      |
| `idempotency`                   | [Lost response after configuration commit](scenarios/idempotency.md)               |
| `failure`                       | [Permanent failure with successful sibling branch](scenarios/failure.md)           |
| `recovery`                      | [Repair a dependency and reset a failed run](scenarios/recovery.md)                |
| `priority`                      | [Urgent work overtakes queued bulk work](scenarios/priority.md)                    |
| `isolation`                     | [Personal capacity while bulk is saturated](scenarios/isolation.md)                |
| `batch 10`                      | [Many independent requests with bounded capacity](scenarios/batch.md)              |
| `batched-personal`              | [Several workflows share batch Activity executions](scenarios/batched-personal.md) |
| `file examples/room.json`       | [Public JSON request examples](scenarios/file.md)                                  |
| `security`                      | [mTLS identity and workflow authorization matrix](scenarios/security.md)           |

## Supporting commands

| Command after `npm run demo --`           | Purpose                                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------------------------- |
| `help`                                    | Prints runnable commands.                                                                     |
| `repair <workflow-id>`                    | Grants configuration permission in the simulator JSON; does not reset Temporal. See recovery. |
| `request start <file> [worker]`           | Validates and starts a JSON request, optionally selecting an eligible worker deployment.      |
| `status <workflow-id>`                    | Queries the provisioningStatus workflow query.                                                |
| `security setup`                          | Generates the dedicated test PKI and fingerprint authorization policy.                        |
| `security matrix`                         | Runs the same matrix as `security`.                                                           |
| `security client-a personal`              | Starts a permitted A request; cross-types are denied.                                         |
| `security client-b room`                  | Starts a permitted B request. Use a second terminal for concurrent clients.                   |
| `start-simulator`                         | Starts the simulator manually, after building.                                                |
| `start-worker latency-sensitive-requests` | Starts a demo-composed interactive worker manually.                                           |
| `start-worker bulk`                       | Starts a demo-composed bulk worker manually.                                                  |

Run manual commands after `npm run build`; they do not compile missing sources.
The managed `dev` and `dev:external` launchers build automatically. Sample files
live in `examples/`: personal.json, room.json, group.json. Their fixed identifiers
must be changed to start independent repeat examples. No real credentials or
enterprise provider settings belong in those payloads.

## Viewer capabilities verified in source

| Capability                                             | Implementation / evidence                                                                                               |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| Fixed business graph from the start                    | Mailbox descriptors and `viewer/src/lib/fixed-graph.ts`; retries/checks do not append business nodes.                   |
| Spinning running/waiting/retrying icons                | `WorkflowNode.tsx` and `execution-spinner` CSS; respects reduced-motion preference.                                     |
| Green success, red failure, queued and retry states    | `stepPresentation` in `WorkflowNode.tsx`.                                                                               |
| Live refresh in both tabs                              | Workflow detail polls every two seconds, including background tabs; browser throttling/network can delay updates.       |
| Activity input, output, failure and attempt inspection | Workflow detail inspector and Activity list.                                                                            |
| Reset failed run                                       | Header **Reset** opens a dialog suggesting a Workflow Task before the failed Activity. Requires allowed write actions.  |
| Old/new run links and comparison                       | Run history source links, Compare with source, reference states on nodes.                                               |
| Completed steps reused after reset                     | Dashed green Reused from previous run badges; this means recorded history reuse, not another idempotent API invocation. |
| Parent/child and shared batcher navigation             | Open child run, Open parent run, Open shared batcher links.                                                             |

There is a Reset button, not a generic Restart-all or selective-redrive button.
Reset creates a new run at a chronological history point. The sequential recovery
scenario reruns only failed configuration; an arbitrary parallel reset may rerun
other work scheduled after that point. Histories remain available subject to
namespace retention. A closed run stops polling; if a reset is made in another
interface, refresh Run history manually to discover the new run. Viewer-initiated
reset navigates directly to the new run with the source as comparison.

## Where changes belong

| Folder                  | Responsibility                                                                  |
| ----------------------- | ------------------------------------------------------------------------------- |
| `demo/config/`          | Presentation pacing defaults.                                                   |
| `demo/scenarios/`       | One Markdown presentation walkthrough per runnable scenario.                    |
| `demo/src/scenarios/`   | Input generation, faults, workload orchestration and JSON repair.               |
| `demo/src/simulator/`   | Simulated provider behavior and persisted resource/permission state.            |
| `demo/src/adapters/`    | Outbound port implementations calling the simulator.                            |
| `demo/src/runtime/`     | Demo worker composition and async pacing, excluded from production composition. |
| `demo/src/fixtures/`    | Sanitized requests and simulator setup helpers shared with tests.               |
| `demo/src/security/`    | Test PKI, certificate identities and authorization matrix.                      |
| `workers/*/worker.json` | Deployed registrations, queues, slots and local replicas.                       |
| `src/mailbox/`          | Real domain, contracts, services, handlers and orchestration.                   |
| `test/`                 | Unit, integration, viewer/browser, security and tooling checks.                 |

Native schedule-triggered starts, autoscaling, actual enterprise providers and
production database failover are not scripted demo scenarios. Do not present them
as verified by these examples. See [presentation guide](../docs/PRESENTATION.md)
and [audit notes](../docs/DEMO_AUDIT.md).

## Test the real presentation timing

`npm run test:presentation` starts a real disposable Temporal server and a demo
bulk worker with fixed 15-second attempts. It invokes the actual two-tab launcher,
checks that both prepares are pending concurrently, waits for both successful
runs and verifies all nine completed Activity durations from Temporal history.
Allow about two minutes. This intentionally slow test is separate from quick
unit/component/integration checks.
