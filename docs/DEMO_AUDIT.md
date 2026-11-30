# Demo inventory and presentation audit

Audit date: 18 December 2026. Based on the v0.8.0 reference archive, with the
presentation changes in this revision. The [scenario inventory](../demo/README.md)
links to 16 individual walkthroughs, including invocation, execution, timing,
expected outcome, observation instructions, and implementation location.

## Findings and changes

| Area                     | Finding                                                                                       | Result in this revision                                                                                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scenario documentation   | Existing scenarios were mostly described in one README and separate recovery/security guides. | All 16 runnable scenarios have a dedicated Markdown walkthrough under demo/scenarios/. Supporting commands are inventoried too.                                                  |
| Activity visibility      | Demo worker had a hardcoded three-second minimum.                                             | Default presentation profile independently chooses 15–30 seconds per attempt. Fast mode and validated duration overrides are explicit.                                           |
| Async behavior           | Activity completion needed to remain visible without blocking other calls.                    | Demo wrapper uses the cancellable Activity SDK sleep and subtracts provider duration. Slots remain occupied while the event loop stays free.                                     |
| Execution budgets        | Normal Activities timed out after 15 seconds; batch Activities after 30 seconds.              | Three-minute per-attempt and fifteen-minute total budgets now accommodate slow tasks, queueing, retries and explicit holds. These workflow options also affect production hosts. |
| Queue demonstrations     | Four slow personal tasks would outlast the old 14-second bulk hold.                           | Bulk hold safety release is 150 seconds; adapter timeout follows it; dispatch observation waits allow 120 seconds.                                                               |
| Two-tab reuse            | No single launcher intentionally started two different base workflow types together.          | shared-activities launches ROOM and GROUP on the same bulk pool and prints both graph URLs immediately.                                                                          |
| Actual shared batch work | Existing batched-personal already coordinates several parents through shared stage batchers.  | Preserved and documented distinctly from independent invocations of common Activity code.                                                                                        |
| Availability waiting     | Short default propagation could become invisible under long Activity padding.                 | propagation explicitly uses 60 seconds. Most normal scripted scenarios use zero propagation for a repeatable one-check flow.                                                     |
| Recovery                 | Native reset, reused results and source-run comparison were already implemented.              | Preserved, verified by real integration checks, and documented with slow pacing and external-viewer action requirements.                                                         |
| UI upstream              | TEMPORAL_UI_URL is more than a native-UI navigation link.                                     | Documentation now states that the graph viewer needs that running HTTP API backend.                                                                                              |
| mTLS roles               | Worker credentials cannot start application workflows under the fingerprint policy.           | Documentation separates worker credentials, scenario CLI start authorization, restricted A/B clients, and the UI backend's viewer certificate.                                   |
| Remote configuration     | External-config templates were previously supplied separately.                                | Included server/client templates and remote deployment guide, retaining explicit schema initialization and separate-UI requirements.                                             |
| Test pacing              | Launcher regression tests inherited manual presentation pacing and existing short deadlines.  | Tests explicitly select short pacing. A separate intentionally slow test:presentation checks real 15-second attempt durations.                                                   |

## Viewer feature confirmation

These features existed in the audited reference; this revision does not replace
the viewer implementation:

- Fixed mailbox business graphs, with stable node identities and positions.
- Running, waiting and retry icons with the execution-spinner animation; reduced
  motion preferences can disable animation. Queued work has its own state.
- Green successful nodes, red failed nodes and retry/attempt information.
- Activity inputs, outputs, latest failures and execution details.
- Reset action on a failed execution, guarded by allowed viewer write actions.
- Suggested chronological reset point before the failed Activity and a reason field.
- A new Run ID after reset, navigation to the new run and comparison with the source.
- Run-history source links and continued access to the original Failed run while
  its history is retained by Temporal.
- Dashed green reused badges for completed results retained before the reset point.
- Parent/child and shared-batcher navigation.

Relevant source: viewer/src/components/workflow/WorkflowNode.tsx,
ExecutionActions.tsx, RunNavigator.tsx, viewer/src/pages/WorkflowDetail.tsx,
viewer/src/lib/fixed-graph.ts, and viewer/src/index.css.

The button is labelled **Reset**, not generic Retry failed steps. Sequential
recovery reruns only failed configuration after the repair. Reset at an arbitrary
parallel-history point can rerun other work after that point. A reused badge means
history reuse; idempotency is the separate requirement that repeated external
operations converge safely.

The selected running run refreshes every two seconds, with background-tab
refresh enabled. Closed runs stop polling. A reset initiated from another UI may
require manually refreshing Run history on an already closed page. Browser
throttling and networking can delay presentation updates.

## Validation and scope

See the current section of [VALIDATION.md](../VALIDATION.md) for completed checks
and environment limits. The live smoke verification uses a disposable real
Temporal server, actual demo worker composition, the shared-activities command,
and server-recorded Activity start/completion events. Unit tests additionally
check the 15–30 second defaults, invalid configuration, elapsed-time subtraction,
failed-attempt pacing, asynchronous waiting, and cancellation propagation.

Production providers remain deliberately unconfigured. The demo does not prove
production readiness of enterprise integrations, remote server configuration,
mTLS certificate issuance in the target environment, autoscaling, schedules,
or database failover. The custom Go binary currently starts its embedded UI only
in demo-dir mode; external-config deployments need a separately running UI backend.
