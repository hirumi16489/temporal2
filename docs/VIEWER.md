# Workflow execution viewer

The viewer concentrates on inspecting workflow graphs, monitoring activities, and managing individual executions. It is a self-hosted web application adapted from `nguyenanhtuan21/temporal-web-visualize`. See `viewer/UPSTREAM.md` for its pinned revision and MIT license.

## Run locally

```sh
npm ci
npm run dev
```

Open the [workflow viewer](http://localhost:7531). Search for the Workflow ID printed by any demo scenario. Use `npm run demo -- retry` to follow transient retries, `npm run demo -- group` to see parallel Activities, or the recovery scenario to see a real reset. [Recovery walkthrough](RECOVERY_DEMO.md)

The managed local stack enables management on its loopback viewer. An external or independently deployed viewer enables management via `VIEWER_ENABLE_WRITE_ACTIONS=true`, subject to the upstream Temporal UI configuration and permissions.

## Start a workflow

Select **Start workflow** from the execution list, choose a workflow type and task queue, and paste one JSON argument. Example inputs are in [examples/](../examples/). The queue defaults to the route from the worker catalog and the dropdown shows any other eligible queues. The viewer generates a Workflow ID for the form. After submission it opens the Run ID returned by Temporal. Use the Workflow ID to correlate resets and logs for that execution.

## Execution list and metadata

When a parent starts a Child Workflow, the history-derived graph displays the child as a separate node. Select it to inspect its status, timestamps, input and result, and use **Open child run** to view its graph. The child detail page links back to the recorded parent run. The room-mailbox parent in `npm run demo -- child-workflows` uses this graph because the number of children comes from its input.

In the [batched personal scenario](../demo/README.md#batch-activity-work-across-personal-workflows), the child page also links to the shared batcher it signalled. Open a batch Activity there to inspect the array of requests and their results.

The standard Temporal UI uses a namespace's Visibility store to discover Workflow Executions. Each execution has a workflow ID, run ID, workflow type, task queue, timestamps and status. Activities scheduled inside a workflow are represented in the execution's history and pending activity state. The standard UI also provides platform-management screens for resources such as schedules and task queues. This viewer focuses on execution-level navigation, graphs, payloads and recovery. [Temporal Visibility](https://docs.temporal.io/visibility) · [Workflow execution](https://docs.temporal.io/workflow-execution)

The list refreshes every five seconds. The default List Filter shows IDs beginning with `mailbox-`. Search using workflow type, status, task queue, or the **Query** control for Temporal's raw List Filter syntax. Clear that query to include all workflow IDs. The main list groups by workflow ID, type, queue, or a Search Attribute on the current page. The default workflow-ID group can expand to show additional matching runs. Use a workflow's **Run history** to discover its other runs, even when they are outside the current list filter or page.

Temporal supports two useful metadata mechanisms.

| Metadata                   | Use                                                         | Example                                                                  |
| -------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------ |
| Built-in Search Attributes | Indexed system fields, available for filtering and grouping | `WorkflowType`, `TaskQueue`, `ExecutionStatus`                           |
| Custom Search Attributes   | Registered, typed and indexed business metadata             | `BusinessDomain = 'Messaging'`, `RequestTags = ['urgent', 'onboarding']` |
| Memo                       | Additional payload-backed metadata displayed with a run     | Human-readable description, business reference                           |

The metadata tab displays decoded Search Attributes and Memo fields. Custom attributes are available for grouping on the list when returned by Temporal. Keyword-list values group by the complete set of values on a record. The query editor can filter by a registered attribute across the Visibility store. Memo is display metadata and is not indexed by Visibility.

For example, a self-hosted operator can register a namespace's business tags.

```sh
temporal operator search-attribute create --namespace default --name BusinessDomain --type Keyword
temporal operator search-attribute create --namespace default --name RequestTags --type KeywordList
```

Include them in a client workflow start after registration.

```ts
import { defineSearchAttributeKey, SearchAttributeType } from '@temporalio/common';

const domain = defineSearchAttributeKey('BusinessDomain', SearchAttributeType.KEYWORD);
const tags = defineSearchAttributeKey('RequestTags', SearchAttributeType.KEYWORD_LIST);

const handle = await client.workflow.start(workflowType, {
  workflowId,
  taskQueue,
  args: [request],
  typedSearchAttributes: [
    { key: domain, value: 'Messaging' },
    { key: tags, value: ['urgent', 'onboarding'] },
  ],
  memo: { requestRef: request.requestId },
});
```

Example List Filters:

```sql
BusinessDomain = 'Messaging' AND ExecutionStatus = 'Failed'
RequestTags = 'urgent'
WorkflowType = 'provisionPersonalMailboxWorkflow'
```

The regular demo can run against external servers without pre-registering optional custom attributes. [Search Attribute reference](https://docs.temporal.io/search-attribute) · [List Filters](https://docs.temporal.io/list-filter)

## Execution views

| View            | Purpose                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------- |
| Workflow        | Versioned business diagram with a live state overlay                                                    |
| Compare runs    | Align matching steps on one fixed graph with a second run's status, inputs, outputs and failures        |
| Activities      | Individual activity schedules, pending state, attempt number, task queue, queue wait and execution time |
| Execution trace | History-derived activity and timer graph, including workflows without a fixed diagram                   |
| History         | Expandable individual Temporal events                                                                   |
| Metadata        | Run details, search attributes, memo, workflow input and output/failure                                 |

The fixed diagram is immediately present. Nodes have stable IDs and locations across live refreshes. Canvas controls support zooming, panning and fit. The view refetches running execution history and Describe information every two seconds, with live pause/resume and manual refresh. Closed executions stop that polling. An open inspector uses the latest node data so activity outputs appear without reopening it. A refresh error leaves the last successful graph visible.

| Appearance            | Meaning                                        |
| --------------------- | ---------------------------------------------- |
| Gray hollow icon      | Not started or not reached                     |
| Blue spinner          | An activity is executing                       |
| Blue clock            | Activity scheduled, awaiting dispatch          |
| Amber spinner         | Availability loop or durable timer wait        |
| Orange rotating arrow | A retry is pending                             |
| Purple pause icon     | Pending activity has been paused               |
| Green check           | Succeeded                                      |
| Dashed green          | Successful result retained from before a reset |
| Red cross             | Failed or timed out                            |

Active spinners use a dedicated CSS rotation animation with reduced-motion support. Describe exposes pending and retry state that may be absent from Event History until an activity finishes. Intermediate attempts are not all separate scheduled nodes. A grouped availability wait combines repeated checks and durable timers, while the Activities tab and trace expose individual recorded schedules.

**Queue wait** shows the measured time from the displayed attempt's schedule to worker pickup, when both timestamps are available. **Execution time** starts at pickup. A completed retry can have a recorded execution time and no queue wait because history keeps the original schedule and the final attempt's start.

## Workflow and activity management

The workflow controls expose **Reset**, **Cancel**, and **Terminate** when enabled and applicable. The reset dialog lists actual Workflow Task events and suggests the task that scheduled the most recently failed activity when that association exists. Enter a reason and confirm. The server validates the selected event against the chosen run's history and calls Temporal's native reset API. Reset creates a new Run ID, and may terminate the current running execution of that Workflow ID, even when the source is an older closed run. Results preceding the selected point can be replayed from history. Work after the point may execute again, including external side effects.

For a pending activity, the Activities tab and node inspector expose **Pause**, **Unpause**, and **Reset activity** when supported by the upstream UI/server. These calls target the exact activity ID within the selected run. Pause controls future attempts and can leave an in-flight attempt running. Activity reset resets attempts and timeouts and may reschedule the activity. A request that is no longer pending is reported as such. Terminal activity failures are recovered through an appropriate workflow reset.

Cancel requests cooperative cancellation. Terminate closes the selected run immediately. Dialogs show the operation and target before submission. Upstream errors are displayed without claiming success. [Temporal reset and cancellation](https://docs.temporal.io/develop/go/workflows/cancellation) · [UI action settings](https://docs.temporal.io/references/web-ui-environment-variables)

## Run history and comparison

A workflow ID can have multiple runs because of resets, workflow retries, Continue-As-New, cron or deliberate ID reuse. The run history combines Visibility discovery with Describe for the current and selected run so newly reset runs can be shown while Visibility catches up. It checks the actual reset marker's `baseRunId` and `newRunId`, or the start event's continuation information. Each related run links to its source when available. On wide displays, run history sits beside the graph. A workflow ID reused for a separate execution does not create an invented reset relation.

After a successful reset, the viewer opens the new run in **Compare runs**, using the original run as the reference. For the same fixed diagram, each node shows the selected state and the reference state. Select a step to view both recorded input/output sets and failures. Counts show reused steps and status changes. When no shared diagram is registered, the viewer displays the two independent observed traces.

Successful activities completed before the selected run's reset marker retain their recorded results and display **Reused from previous run**. The activity inspector includes the source run and fork event. A scheduled activity completed after the fork is classified as newly executed. A grouped step counts as reused only when all its recorded activity outcomes precede the fork. Missing history or retained metadata is reported as unavailable. Histories remain subject to namespace retention.

## Deploy on a server

```sh
npm run build:production
npm run release:stage -- viewer ../viewer-release
```

The stage includes the static frontend under `build/viewer`, Node's built-in HTTP server, the shared `viewer/history.mjs` helpers, and upstream license/attribution. It requires no runtime npm installation.

| Variable                      | Meaning                                      | Default                                                                  |
| ----------------------------- | -------------------------------------------- | ------------------------------------------------------------------------ |
| `VIEWER_HOST`                 | Listen interface                             | `127.0.0.1`                                                              |
| `VIEWER_PORT`                 | HTTP port                                    | `7531`                                                                   |
| `TEMPORAL_UI_URL`             | Temporal UI reachable from the viewer server | `http://localhost:8233`                                                  |
| `TEMPORAL_NAMESPACE`          | Initial search namespace                     | `default`                                                                |
| `VIEWER_ENABLE_WRITE_ACTIONS` | Enable native execution management           | `false` for standalone/external, automatic for the managed loopback demo |
| `VIEWER_URL`                  | Optional URL printed by demo CLI             | `http://localhost:7531`                                                  |

Start the staged server with `node viewer/server.mjs`. The full monorepo also supports `npm run app:start -- viewer`.

Use your existing TLS/SSO policy and operator access controls before enabling write actions on a shared viewer. The viewer displays potentially sensitive workflow payloads, lacks independent user authentication, and acts through its configured upstream Temporal UI's identity. It fetches the upstream UI settings and honors its write-action switches. Server-side mutation requests use the upstream-issued CSRF cookie/header pair. Browser requests use same-origin JSON and explicit allowlisted routes, with cross-origin mutations rejected. Upstream authorization remains the decision point. The independent mTLS scenario enables management with its dedicated viewer certificate. For a dev server, configure the Temporal UI backend with that certificate and the graph viewer with its HTTP URL. See the [mTLS viewer deployment walkthrough](MTLS_DEMO.md#configure-the-viewer-on-a-dev-server). An authenticated upstream needs a deployment-specific server authentication adapter when its normal session cannot be used by this service.

Expose the viewer at the root of a dedicated host and preserve the incoming Host header at the reverse proxy. All browser requests use the same origin. Configure the upstream endpoint from the viewer server's network, independent of worker SDK TLS configuration.

## Graph definitions and data limits

Domain-owned fixed topology lives in `src/mailbox/presentation/`. Generic diagram contracts and registry validation live in `src/platform/visualization/`. The viewer imports descriptors through `src/registry.ts`. Each registered graph has explicit step names, stable positions, activity-type bindings and edges. When the workflow changes, review its descriptor and increment the diagram version. Versions are currently display metadata rather than a historical version selector.

History-derived traces infer observed workflow-task command batches using Temporal event IDs. Arbitrary future TypeScript paths, child-workflow subgraphs, and all individual retry-attempt timelines cannot be reconstructed from the recorded events alone. The trace and any mismatch notice expose unmatched activities.

The main list is paginated in 50-run pages. Run history loads 12 Visibility records per page, adds the current and selected runs on the first page, and reads history with bounded concurrency. Lineage extraction is capped at 20 history pages per run, and the detail endpoint rejects histories beyond 1,000 pages. Run history refreshes every 15 seconds while the selected execution is running and live refresh is enabled, and can be refreshed manually after closure. The prototype refetches complete history snapshots, so broad deployment should consider incremental history or caching.

The default json/plain payload codec is decoded for both views. Custom, binary, or encrypted data retains its encoding and base64 representation. The viewer does not execute application codecs.

## Source ownership

| Change                                                   | Location                                                                             |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Native UI HTTP access, action policy, history pagination | `viewer/server-lib.mjs`                                                              |
| Reset point and run relationship parsing                 | `viewer/history.mjs`                                                                 |
| Search, grouping and pagination                          | `viewer/src/pages/Dashboard.tsx`, `viewer/src/components/workflow/WorkflowTable.tsx` |
| Live execution and comparison                            | `viewer/src/pages/WorkflowDetail.tsx`                                                |
| Workflow and activity actions                            | `viewer/src/components/workflow/ExecutionActions.tsx`                                |
| Individual activity list                                 | `viewer/src/components/workflow/ActivityList.tsx`                                    |
| Fixed graph / trace                                      | `viewer/src/lib/fixed-graph.ts`, `viewer/src/lib/graph-transformer.ts`               |
| Payload decoding                                         | `viewer/src/lib/payloads.ts`                                                         |
