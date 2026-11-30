# Observability for Temporal workers on Kubernetes

Use this guide to answer three questions during a rollout or a burst. **Where is work waiting? What is limiting the worker pool? Which business operations are affected?**

A Kubernetes Deployment controls the number of worker Pods. Each worker process controls its own Workflow Task and Activity Task concurrency. With one SDK worker per Pod and a fixed limit of four activity slots, three ready replicas provide up to twelve concurrent Activity Task slots. CPU, memory, and provider quotas can limit throughput before all of those slots are useful. Show slot limits and ready replica counts together. [Temporal worker performance](https://docs.temporal.io/develop/worker-performance) · [Kubernetes Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)

## What the prototype emits today

| Signal                   | Where it comes from                                                  | What you can see today                                                                                                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker metrics           | Temporal TypeScript SDK in the shared worker runtime                 | Optional OTLP/HTTP export. Includes activity execution and queue wait histograms, Workflow Task execution and replay, and slot usage where emitted by the SDK. Verified against a local receiver.                            |
| Worker and activity logs | Worker process stdout/stderr and Temporal's activity-context logger  | Startup reports namespace, queue, configured concurrency, and registered workflows and activities. Activity logs report the operation and attempt. The shared SDK logger removes the task token from top-level log metadata. |
| Per-execution history    | Temporal Service, viewed through Temporal UI or the prototype viewer | Inspect an execution's steps, task queues, timing, inputs and outputs where available, and failures.                                                                                                                         |
| Scenario measurements    | Local provider simulator and scenario runner                         | The isolation scenario reports the personal request's elapsed time and peak in-flight provider calls by pool.                                                                                                                |

The cluster deployment needs to supply collection, storage, dashboards and alerts. Service and Kubernetes metrics come from their respective platforms. Distributed trace export, custom provider and business metrics, and a production business event schema still need application instrumentation. [Worker runtime](../src/platform/worker-runtime/index.ts) · [OTLP integration test](../test/integration/dev-runner.test.ts) · [SDK metrics reference](https://docs.temporal.io/references/sdk-metrics)

## How the signals flow

```mermaid
flowchart TB
    W["Temporal Worker SDK"] -->|OTLP metrics| M["Collector metrics pipeline"]
    S["Temporal Service"] -->|Scraped metrics| M
    K["Kubelet and Kubernetes API"] -->|Pod and Deployment metrics| M
    L["Container stdout and stderr"] -->|Filelog receiver| G["Collector logs pipeline"]
    A["Application instrumentation"] -->|Provider and outcome metrics| M
    A -->|OTLP spans| T["Collector traces pipeline"]
    M --> MB["Metrics backend"]
    G --> LB["Logs backend"]
    T --> TB["Traces backend"]
```

The Collector receives each signal, attaches or normalizes metadata, and exports it to the platform's backends. An existing platform agent or scraper can provide the same inputs. Use one collection path per source so the same data is ingested once. Temporal UI and the prototype viewer read workflow history directly from Temporal. [Collector configuration](https://opentelemetry.io/docs/collector/configuration/)

### Configure each source

| Source                              | Collection and destination                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Worker SDK metrics**              | Send OTLP/HTTP from each worker process to the Collector's metrics pipeline. Export to the metrics backend for worker and queue dashboards.                                                                                                                                                                                                                                                                                            |
| **Temporal Service metrics**        | Scrape the service's Prometheus endpoint when self-hosted. For Temporal Cloud, use the namespace's supported OpenMetrics feed. Use the managed service or task-queue API for backlog statistics where available. Chart service latency and errors separately from worker measurements.                                                                                                                                                 |
| **Pod resources and cluster state** | Collect container and Pod resource usage from the kubelet or the platform's existing Kubernetes metrics pipeline. Collect Deployment and Pod state from the Kubernetes API. Confirm that the platform container metrics pipeline also supplies CPU throttling. With OpenTelemetry, a node-level Collector DaemonSet can run `kubeletstats`. Use one cluster-wide `k8s_cluster` receiver per cluster when it supplies Deployment state. |
| **Worker and application logs**     | Collect container stdout/stderr using the platform's node log agent or an OpenTelemetry `filelog` receiver on each node. Enrich with Pod and Deployment identity, then send to the logs backend. Parse the current human-readable worker output, or emit structured JSON as part of application instrumentation.                                                                                                                       |
| **Application metrics and traces**  | Instrument activity adapters and workflow entry points as needed. Send custom counters and histograms to the metrics pipeline, and OTLP spans to the traces pipeline. Use Temporal's OpenTelemetry interceptors for context across workflow and activity boundaries when tracing is enabled.                                                                                                                                           |

[Temporal self-hosted monitoring](https://docs.temporal.io/self-hosted-guide/monitoring) · [Temporal Cloud OpenMetrics](https://docs.temporal.io/cloud/metrics/openmetrics/faq) · [OpenTelemetry Kubernetes Collector components](https://opentelemetry.io/docs/platforms/kubernetes/collector/components/) · [Temporal TypeScript observability](https://docs.temporal.io/develop/typescript/platform/observability)

### Enable worker metrics in this repo

For a local Collector with OTLP/HTTP enabled, put this in the root `.env`. The same setting can be passed to the worker container in Kubernetes using the Collector Service address and the metrics path.

```dotenv
TEMPORAL_METRICS_OTLP_HTTP_URL=http://127.0.0.1:4318/v1/metrics
```

Restart the workers after setting it. The setting takes the full metrics URL. The SDK gives `OTEL_EXPORTER_OTLP_ENDPOINT` precedence if that variable is also set, so check the final worker environment. Start with the [isolation scenario](../demo/README.md) and confirm that the metrics backend receives worker series for both worker pools. This setting enables SDK metrics. Log shipping and trace export each need their own pipeline. [Environment example](../.env.example) · [TypeScript SDK metrics configuration](https://docs.temporal.io/develop/typescript/platform/observability)

### Correlate signals

Use **environment, Temporal namespace, task queue, task kind, and Kubernetes Deployment** as the main dashboard filters. Use workflow or activity type where the source supplies it. A Kubernetes namespace and a Temporal namespace are distinct fields. Keep the emitting Pod or worker instance on individual series so cumulative counters from different replicas remain distinguishable. Aggregate across instances for pool-level views.

The prototype tags worker metrics with `worker_deployment` and `worker_instance`. In Kubernetes, enrich telemetry with Pod identity and Deployment metadata, for example with the `k8sattributes` processor. Verify Pod association when traffic passes through another Collector or proxy. Kubernetes resource metrics will usually have Deployment/Pod identity and Temporal queue statistics will have queue identity. Use the worker registration or deployment inventory to connect them. [Kubernetes attributes processor](https://opentelemetry.io/docs/platforms/kubernetes/collector/components/#kubernetes-attributes-processor)

## What to observe

### Worker capacity and queue health

| Signal                 | What to track                                                                                                                                                                          | What it answers                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Queue backlog          | Approximate pending count, oldest queued age where available, and task add/dispatch rates. Break down by queue and Workflow/Activity Task kind.                                        | Is a burst clearing or is work accumulating?                                                             |
| Time to pick up a task | p50 and p95 schedule-to-start latency for activities and Workflow Tasks. Pair it with oldest backlog age, which covers work still waiting to be picked up.                             | Are requests starting within the workload's latency objective?                                           |
| Worker capacity        | Slots used and available by task kind, worker/poller presence, ready vs desired Pod replicas, and scaling/rollout events.                                                              | Is the configured capacity online, and which kind of work is exhausting it?                              |
| Activity execution     | Attempts per second, mean and p95 execution time, failures, timeouts, and retries. Break down by activity type when available.                                                         | How many slots does this work occupy, and did attempts get slower or more frequent?                      |
| Workflow execution     | Workflow Task rate, execution duration, replay latency, and cache pressure when available. Track end-to-end workflow duration separately.                                              | Is orchestration itself expensive, or is the request spending its time waiting for activities or timers? |
| Kubernetes resources   | Container CPU usage and throttling, memory working set against limits, restarts/OOM events, and readiness. Add Node.js heap and event-loop delay if process-level diagnosis is needed. | Can one Pod handle more concurrent work, or is each Pod already resource-constrained?                    |
| Dependency pressure    | Provider request rate, duration, errors, timeouts, and throttling, broken down by provider and operation.                                                                              | Would adding capacity help, or would it increase pressure on a shared upstream quota?                    |

Use queue statistics exposed by your Temporal environment, for example enhanced task-queue describe where supported. Backlog statistics are estimates. Measure steady traffic and the burst windows that matter to each pool. Start with the SDK's built-in signals for `temporal_activity_execution_latency`, `temporal_activity_schedule_to_start_latency`, and `temporal_worker_task_slots_used` / `temporal_worker_task_slots_available`. Confirm the exported names and labels in your backend. [Task queue statistics](https://docs.temporal.io/develop/worker-performance/task-queues) · [SDK metrics](https://docs.temporal.io/references/sdk-metrics) · [Kubernetes system metrics](https://kubernetes.io/docs/concepts/cluster-administration/system-metrics/)

### The metrics that drive the decision

Apply the same reasoning as for any queue and worker pool. Producers add work, workers take it, and a sustained difference builds a backlog. The queue tells you that demand and capacity are out of balance. Worker, Pod and provider metrics tell you which change could restore the balance.

1. **Oldest queued age and p95 schedule-to-start are the main latency signals.** Depth is useful context. A backlog of 500 tasks that clears in two seconds can meet the objective, while 20 tasks waiting a minute can breach it. Schedule-to-start is measured on tasks that get picked up. Oldest age still tells you something when workers are unavailable and nothing starts.
2. **Arrival and dispatch rates explain whether the backlog will clear.** Compare them in the burst window, by queue and task kind. If about 50 tasks/s arrive and 40 tasks/s are dispatched for a minute, roughly 600 tasks accumulate over that minute, ignoring expirations and other removals. A brief burst can be acceptable if the pool drains it within the latency objective.
3. **Slot occupancy and execution duration tell you why workers fall behind.** Slots near capacity with flat execution time suggest that the pool cannot absorb the incoming volume. Rising execution time or retry rate increases slot demand even at the same business request volume. Compare business completions with attempt throughput so a retry storm does not look like useful work.
4. **CPU, memory and provider signals tell you where you can add capacity.** Low CPU alongside full slots can mean I/O-bound work. Check memory and provider headroom before raising per-Pod concurrency. If CPU throttling or memory pressure is already high, test more Pods. A provider quota shared by all Pods can remain the bottleneck after either change.

View these on the same timeline. Grouping by Deployment and queue shows contention, and filtering by activity or workflow type helps identify the workloads contributing to it. Use business completion latency and success rate to verify that the change helped users. [Temporal task queue statistics](https://docs.temporal.io/develop/worker-performance/task-queues) · [Temporal worker performance](https://docs.temporal.io/develop/worker-performance)

### Business outcomes, logs, and traces

- **Business metrics** show requests accepted, fulfilled, and failed, plus end-to-end completion time against the business objective. An activity retry is an attempt outcome. Count the completed business outcome once per request using a reliable completion source. Group by bounded dimensions such as request kind and outcome.
- **Operational logs** explain worker behavior such as startup registrations, connection failures, retries, shutdowns, and a provider timeout. **Business logs** explain what action occurred and its outcome, such as mailbox provisioning completed or permission denied. Use stable event names, outcome/error category and correlation identifiers. Capture workflow ID, run ID and activity attempt where applicable. Keep credentials, task tokens and sensitive request payloads out of the log stream. Apply retention and access appropriate to the business events.
- **Traces** follow a particular execution through the request entry point, Temporal calls, Activity attempts, and provider calls. Capture spans at instrumented boundaries and keep workflow instrumentation replay-aware. Include trace IDs in application logs when available. Keep run, workflow and request identifiers in logs, traces or Temporal history rather than using them as metric dimensions.

## Make a capacity decision

| Observation during a burst                                                                           | Decision to test                                                                                                   |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Queue age rises, activity slots fill, and Pods have CPU/memory headroom. Provider latency is stable. | Raise activity concurrency per Pod in a controlled test. Check Pod memory, provider throughput and p95 queue wait. |
| Queue age rises and Pods are CPU- or memory-constrained. Provider capacity is available.             | Add replicas of that worker Deployment and compare queue drainage and resource usage.                              |
| Activity duration and provider throttling rise together.                                             | Check provider quotas and concurrency or rate limits before increasing worker throughput.                          |
| A batch burst breaches an interactive queue-wait objective when both share workers.                  | Give the interactive workload reserved capacity in a separate Deployment and compare at a fixed total slot budget. |
| Slots sit idle and queues consistently clear within the objective across representative bursts.      | Test fewer slots or replicas and observe readiness, recovery after a burst, and tail latency.                      |

### Decide whether to scale a pool or split it

**Scale a pool** when its workloads can share a resource budget and scaling policy while meeting their latency objectives. Increase per-Pod slot limits when the Pod and provider have headroom. Increase Pod replicas when the pool needs more compute or needs to keep per-Pod concurrency fixed. Both options give the existing registrations more shared capacity.

**Split a pool** when the workloads need different limits or scaling schedules, or one workload's bursts make another miss its latency objective. A distinct queue and worker Deployment let you reserve capacity and scale that workload separately. Check the trade-off by measuring both workloads. The reserved pool may sit idle at times, and the other pool has fewer slots at the same total budget. A shared downstream quota still needs its own capacity or rate policy.

For an initial estimate, multiply **activity attempts per second × mean seconds running per attempt** over a representative window. Include retries and I/O wait. The result is average occupied slots at steady state. The example below has three ready Pods with four slots each.

| Work on the pool          | Attempt rate | Mean run time | Estimated slots occupied |
| ------------------------- | -----------: | ------------: | -----------------------: |
| Existing interactive work |          8/s |        250 ms |                        2 |
| Proposed batch work       |          5/s |           2 s |                       10 |
| Combined                  |              |               |                 12 of 12 |

That leaves no headroom even at the average. If you try adding the batch activity to the same Deployment, measure whether the interactive p95 queue wait remains within its objective during a batch burst. Compare with an isolated configuration under the same offered load, total slot and resource budget, and provider conditions. If both classes miss their objectives, test a capacity or dependency change. If isolation preserves the interactive objective while batch still drains in time, the measurements give you a reason to maintain two Deployments.

Start with a dashboard per worker Deployment that places **queue wait and oldest age, slot usage, activity execution duration, ready replicas, CPU, memory, and provider errors** on the same time axis. Alert on sustained violations of the queue-wait or business completion objective, with slot pressure, resource metrics and downstream errors available for diagnosis. Define thresholds from the workload and observed bursts.

Before registering a new workflow or activity on an existing worker, compare its expected volume, duration and resource profile with what the worker already serves. Run a representative mixed-load test and check whether existing work still meets its queue-wait objective. In this prototype, `npm run demo -- isolation` holds the bulk Activity slots with room requests and starts a personal request on the independent latency-sensitive worker pool. It verifies personal completion while the bulk slots remain occupied. The `priority` scenario reports first Activity dispatch order for requests sharing the bulk queue. An A/B test of shared versus reserved capacity would also require a shared-pool configuration and repeated runs under the same workload and slot budget.
