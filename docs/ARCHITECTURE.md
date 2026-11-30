# Worker placement and routing

A workflow definition describes orchestration. An activity definition connects a Temporal invocation to an application service or provider operation. A worker deployment selects a set of these definitions and provides the compute that runs them.

## Read the current topology

The mailbox scenario assumes personal requests represent latency-sensitive traffic and room/group requests supply a burst workload. The pools are named for those workload characteristics. The default placements are a starting point for measuring isolation.

| Worker                       | Queue                             | Workflow registrations                               | Activity registrations                                         | Slots per Pod                      |
| ---------------------------- | --------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------- |
| `latency-sensitive-requests` | `workers.interactive-requests.v1` | Personal mailbox provisioning                        | Prepare, provision, check readiness, configure                 | 8 Workflow Tasks, 4 Activity Tasks |
| `bulk`                       | `workers.bulk-requests.v1`        | Room and group mailbox provisioning, room-set parent | The same four activities, plus distribution-group provisioning | 8 Workflow Tasks, 2 Activity Tasks |

Each worker can run workflows and activities together. Workflow Tasks and Activity Tasks use separate slot limits and share the Pod's resources. One worker process per Pod gives Kubernetes an independent replica control for each pool. Worker definitions contain the native local replica count. For Kubernetes, the Deployment's replicas or autoscaler own the count.

[Latency-sensitive requests registration](../workers/latency-sensitive-requests/worker.json) · [Bulk registration](../workers/bulk/worker.json) · [Kubernetes deployment](DEPLOYMENT.md)

## Follow a request

1. A client asks to start a workflow type. `workflowQueue(type, worker?)` resolves the default or validates an override against worker registrations. The client passes the resulting queue to Temporal.
2. The runtime polls that queue with the configured workflow bundle and activity registrations. The build produces a bundle exporting the workflows explicitly named by that worker.
3. A workflow uses `mailboxActivity(type, worker?)` to schedule an activity. It resolves a default from [src/routing/defaults.ts](../src/routing/defaults.ts) or an explicit eligible worker. Personal workflows select `latency-sensitive-requests` for their four activities. Room and group leave those activities on their default `bulk` route.
4. The target worker finds the handler for the registered type. It executes the same TypeScript implementation regardless of the selected pool.

The room-set parent also resolves the room workflow's queue with `workflowQueue` when calling `executeChild`. Each room runs under its own Workflow ID and Event History. The parent returns the room results in request order.

For example, `npm run inspect:queues -- activity configureMailbox` lists `bulk` as the default and `latency-sensitive-requests` as eligible. `provisionMailboxDistributionGroup` only has one eligible placement. The shared runtime loads the handlers named in the selected worker definition.

The worker manifest maps Temporal type names to module paths relative to `src/`. For example, `mailbox/activities/configure` points to `src/mailbox/activities/configure.ts`. The list in `workers/catalog.ts` exposes those manifests to the resolver and build. Queue lists are derived directly from registrations. Startup and build validation check the slot settings, defaults and named exports.

## Add or move work

1. Put workflow or activity code in `src/<context>/workflows/` or `src/<context>/activities/` and update its typed contract as needed. Use the application layer for business rules and ports. Keep provider calls outside the workflow sandbox.
2. Decide which existing pool can absorb the new work. Compare latency targets, burst overlap, activity duration, slot usage, Pod resources and provider quotas. Run a mixed-load test. [Observability guide](OBSERVABILITY.md)
3. Add a registration to the selected worker. For a new pool, create a worker directory with its own `worker.json` and `deployment.yaml`, then add the manifest to `workers/catalog.ts`. Set a default route for the type. Existing implementations can be registered in more than one pool.
4. Run the inventory and targeted build. Stage and deploy that worker with its own replicas and resources. Review routing changes for open workflow executions before rolling them out. [Migration notes](WORKER_MIGRATION.md)

The optional Go Temporal Server installs a native `ClaimMapper` and `Authorizer`. It verifies the client certificate and evaluates the workflow type, queue and execution ownership at the server. The worker pools connect through that same mTLS frontend with their own certificate. [Native mTLS walkthrough](MTLS_DEMO.md)
