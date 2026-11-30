# Move from the role-split layout to workload deployments

The previous prototype ran a single workflow queue and separate personal/standard activity pools. This layout starts new mailbox workflows on `workers.interactive-requests.v1` or `workers.bulk-requests.v1` and sends activities to those queues through explicit placement.

In an existing Temporal namespace, leave the old worker release connected to its old queues while existing executions and scheduled work still need it. Start the new deployments and verify they can consume tasks before switching starts or schedules to the new queues. Update the server authorization policy alongside callers that change queue names. Roll out changes to activity routing in workflow bundles with replay and versioning considerations for open executions. Use a fresh namespace for a prototype run when that is simpler.

| Old path or command                                               | Current path or command                                                                                         |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Worker apps and capability packages under `apps/` and `packages/` | `src/mailbox/` for business code, `src/platform/` for runtime code, and deployment definitions under `workers/` |
| Per-workspace `dist/`                                             | Root `build/`                                                                                                   |
| `config/mailbox/capacity.json`                                    | Per-worker slot limits in `worker.json`, Kubernetes scaling in `deployment.yaml`                                |
| `npm run pools:list`                                              | `npm run inspect:queues -- activity configureMailbox`                                                           |
| `npm run workspace:catalog`                                       | `npm run inspect:workers`                                                                                       |
| `npm run app:start -- activity-worker personal`                   | `npm run app:start -- worker latency-sensitive-requests`                                                        |
| `npm run demo -- start-worker personal`                           | `npm run demo -- start-worker latency-sensitive-requests`                                                       |
| `npm run demo -- start-worker standard`                           | `npm run demo -- start-worker bulk`                                                                             |
| `release:stage -- workflow-worker` or `activity-worker`           | `release:stage -- latency-sensitive-requests` or `bulk`                                                         |

The TypeScript SDK, viewer build dependencies and mailbox workflow/activity type names keep their pinned versions and names.

The worker selector `interactive` is now `latency-sensitive-requests`. It polls the existing Temporal queue `workers.interactive-requests.v1`. Use the new worker name in dashboard filters on `worker_deployment`. When updating an existing Kubernetes Deployment in place, retain its resource name and selector labels and update its image and worker argument.
