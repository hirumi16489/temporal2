# Presenting industrialisation

The objective is to show how teams maintain, deploy, operate and recover automation, using real Temporal behavior and honest provider boundaries. The simulator controls external conditions; production services/handlers and orchestration remain the execution path.

## Start with ownership and deployment

Show the source-layout table in README and one inbound handler next to its service and outbound port. Point out that they are folders/modules in src/mailbox, while worker deployments own registration, queue and capacity. The workflow imports an application contract, not the implementation. Show the enterprise host refusing unconfigured providers: it cannot accidentally operate against local mocks.

Build and stage the latency-sensitive requests worker, bulk worker and viewer using `build:production` and `release:stage`. Open the two worker definitions and their staged `release.json` files to show which queue and registration bundle each rollout owns. Both workers reuse the same mailbox activity sources.

## Demonstration sequence

The [complete scenario inventory](../demo/README.md) links to an individual Markdown walkthrough for every runnable example. Start with `shared-activities` for the two-tab comparison, `group` for parallel branches, then `recovery` for operator intervention. Reserve several minutes per scenario.

| Scenario                   | Run                                                           | What to inspect                                                               | What it establishes                                                                |
| -------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Shared capabilities        | `npm run demo -- personal`, then `room`, then `group`         | Explicit workflows, shared activity names, room inputs and group branches     | Reuse without one giant branching workflow                                         |
| Transient failure          | `npm run demo -- retry`                                       | Provision node retries; earlier successful activities remain completed        | Retry scope belongs to the activity boundary                                       |
| Lost response after commit | `npm run demo -- idempotency`                                 | Failure/retry and persisted configured state                                  | External operations must converge after uncertain outcomes                         |
| Partial business failure   | `npm run demo -- failure`                                     | Red configuration node alongside successful group branch                      | Failure classification and independent branch visibility                           |
| Operator recovery          | `npm run demo -- recovery`; repair JSON; Reset in Temporal UI | Old Failed run, new Run ID, reused badges and configuration-only re-execution | Recovery after an external issue is repaired without custom waiting workflow logic |
| Native task priority       | `npm run demo -- priority`                                    | Later urgent Activity starts first on the shared bulk queue                   | Temporal orders waiting work within a partition                                    |
| Capacity isolation         | `npm run demo -- isolation`                                   | Personal request completes with every bulk Activity slot occupied             | Independent worker capacity even with shared implementation                        |
| Bounded throughput         | `npm run demo -- batch 10`                                    | Queued activities and configured concurrent slots                             | Capacity is supplied by workers, not by queue names                                |
| Live operations view       | Open a `retry` or `group` run in the viewer                   | Activity retries, parallel branches and input/output                          | Inspect the same executions used throughout the demo                               |

Run recovery after the others when explaining failure semantics. The terminal prints the repair command and exact reset event ID. Its expected initial exit code is 1. The repair changes dependency state only; Reset creates a new execution run. Source-run links preserve access to the failed run while Temporal retains its history.

`latencyMs` slows simulated provider calls; `propagationMs` controls when a created mailbox becomes readable. They are test controls, not production request fields. All demo-worker attempts use a 15–30 second target by default; recovery also uses 1500 ms provider calls. Configure pacing in .env or demo/config/pacing.json.

## Two-client security boundary

Run the [mTLS matrix](MTLS_DEMO.md) after showing the centralized start API. Both clients use the same secure endpoint but present separate certificates. Client A starts personal workflows; Client B starts room workflows. Show denied cross-start/read attempts in the Temporal Server authorization log and the two allowed executions in the viewer. Explain authentication versus authorization and why denied starts produce no workflow history.

The Go server is a separate Temporal infrastructure release. Authentication and workflow authorization happen in Temporal's own frontend. Worker slots and task queue isolation govern capacity.

## Explain how changes are released

- A new workflow can reuse already-deployed activities if its required names/contracts exist. Deploy the workflow host only.
- A compatible adapter/service fix can deploy through the activity host without rebuilding workflow behavior.
- A dedicated pool requires consumers of that queue; naming a queue alone does not deploy capacity.
- A contract change is a compatibility rollout across independently running producers/consumers. A source package version is not a substitute for wire/versioning policy.
- Existing workflow histories constrain orchestration changes. Reset recovery is not an excuse to disregard replay compatibility.

## Evidence and limits

The real integration tests verify retries, post-commit convergence, failure with successful sibling work, dedicated capacity, native server restart persistence and reset call counts. The reset test proves prepare/provision/readiness execute once and configuration twice, checks the failed history is still accessible, and validates reused-node provenance against real server events.

Selective reset for arbitrary parallel histories is not promised: reset uses a chronological point. Domain provider integration, SSO/TLS, secrets, production health/telemetry, version-routing policy and autoscaling remain environment-specific work. Native development Temporal and the single-process JSON simulator are local tooling. Schedule-triggered starts are a native Temporal capability but are not currently a scripted presentation scenario in this repository. Keep those distinctions explicit rather than presenting the POC as a complete production platform.
