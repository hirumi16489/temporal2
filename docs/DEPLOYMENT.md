# Deploy and scale workers

Each worker directory contains two distinct configurations.

| File              | Controls                                                                                                                                                                               |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `worker.json`     | Task queue, exact workflow and activity registration using paths relative to `src/`, workflow slots, activity slots, optional queue-wide activity rate and local development replicas. |
| `deployment.yaml` | Kubernetes Pod template, image, readiness probe, CPU/memory budget and replica count.                                                                                                  |

One Pod runs one worker process. A Deployment replicates the entire registration set. Each worker may register workflows and activities and has independent concurrency settings for both task kinds. With two ready latency-sensitive request Pods and four activity slots per Pod, the pool has up to eight concurrent Activity Tasks. CPU, memory and shared provider quotas can cap effective throughput.

## Build one deployment

```sh
npm ci
npm run build:production -- latency-sensitive-requests
npm run release:stage -- latency-sensitive-requests ../latency-sensitive-requests-release
```

The targeted build bundles only the selected worker's workflows. The staged release includes its selected activity handlers and their compiled dependencies, routing registration metadata, a locked install, and the selected deployment manifest. The generated `release.json` and `RELEASE.md` record its entry point and arguments.

Build the image from the staged directory with its Dockerfile. Set the Deployment to the resulting image in your registry. The examples reference a ConfigMap named `temporal-worker-environment`. Supply the Temporal address and namespace there, mount credentials or CA material using the Kubernetes configuration for your environment, and set the existing `TEMPORAL_TLS_*` variables if needed. Supply the Collector's OTLP metrics URL to enable the built-in worker metrics export.

The enterprise worker binds mailbox provider ports in `src/mailbox/activities/providers/index.ts`. It fails before polling with `ExternalAdapterNotConfigured` until real provider adapters are supplied. Use `npm run dev` to run the same registrations with the local simulator.

The sample Deployments use an HTTP readiness probe backed by the worker runtime's `RUNNING` state. This indicates that the local SDK worker has started. Use queue dispatch, poller presence and connection telemetry to evaluate Temporal reachability. The worker has a 30-second activity drain window, a 45-second forced shutdown bound, and a 60-second Pod termination budget.

## Change capacity

- Set `WORKFLOW_TASK_CONCURRENCY` and `ACTIVITY_CONCURRENCY` on a specific worker Deployment to override per-Pod slot defaults. Update a manifest and roll the Pods if you want the change to be the default for that worker. `ACTIVITY_RATE`, when supplied, sets a queue-wide dispatch rate.
- Change Deployment replicas or its autoscaling policy to scale horizontally. Use [queue, slot and Pod telemetry](OBSERVABILITY.md) to decide whether to adjust concurrency, replicas or workload placement.
- Keep live and planned capacity visible together. `npm run inspect:workers` reports checked-in definitions. Kubernetes Deployment status reports ready and desired replicas. Temporal queue and worker metrics show the actual demand and throughput.

Local startup launches the `localReplicas` count for each worker in its registration. Local stack execution uses Node and the native Temporal CLI. The release Dockerfile is for image build and deployment.

## Other artifacts

Build the worker and viewer release targets with `npm run build:production`. Stage the standalone graph viewer with `npm run release:stage -- viewer <new-directory>`. Build the optional mTLS Temporal Server with `npm run build:temporal-server` and stage it with `npm run release:stage -- temporal-server <new-directory>`. [Native mTLS server](MTLS_DEMO.md) · [Viewer](VIEWER.md)

See [worker migration](WORKER_MIGRATION.md) for queue compatibility and rollout sequencing.
