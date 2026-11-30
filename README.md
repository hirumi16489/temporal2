# Temporal worker monorepo

The repo separates application source under `src/` from deployment definitions under `workers/`. A worker is an independently deployable unit of compute, defined by what it registers, what queue it polls, and how much work each Pod can run. The mailbox example shows two workload pools sharing activity implementations and scaling independently.

## Find what you need

| I want to                                         | Start here                                                                                                                                               |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Follow or change a workflow                       | [src/mailbox/workflows/](src/mailbox/workflows/)                                                                                                         |
| Change an activity                                | [src/mailbox/activities/](src/mailbox/activities/)                                                                                                       |
| Change mailbox business rules or provider ports   | [src/mailbox/application/](src/mailbox/application/) and [src/mailbox/domain/](src/mailbox/domain/)                                                      |
| See what a worker runs and set its slots          | [workers/latency-sensitive-requests/worker.json](workers/latency-sensitive-requests/worker.json) or [workers/bulk/worker.json](workers/bulk/worker.json) |
| Change replicas, Pod resources or probe settings  | The `deployment.yaml` next to that worker definition                                                                                                     |
| Change where a call goes by default               | [src/routing/defaults.ts](src/routing/defaults.ts)                                                                                                       |
| Inspect live runs, simulate failures or run tests | [viewer/](viewer/), [demo/](demo/), [test/](test/)                                                                                                       |

Shared worker loading, connections and the native mTLS server live in [src/platform/](src/platform/). Generated code and bundles go under one root `build/` directory. The root manifest owns backend dependencies and commands. The viewer has its own frontend manifest.

## Run the prototype

Use Node.js 24.15+ on the Node 24 line, Node.js 22.22.2+ on the Node 22 line, or Node.js 26+. Install the native Temporal CLI on PATH or set `TEMPORAL_CLI_PATH`. From the repo root run:

```sh
npm ci
npm run dev
```

This starts Temporal, both mixed workers, the simulated provider and the graph viewer. Use `npm start` for the stack without source watching. For an existing Temporal service, set `TEMPORAL_ADDRESS`, `TEMPORAL_NAMESPACE`, and `TEMPORAL_UI_URL` in `.env`, then use `npm run dev:external`. The launcher starts the local applications and connects to the external Temporal service.

Open the [workflow graph](http://localhost:7531) or [local Temporal UI](http://localhost:8233). In a second terminal, run `npm run demo -- priority` to observe urgent work overtaking the backlog on a shared queue. Run `npm run demo -- isolation` to observe personal requests completing while room requests occupy the bulk activity slots. [Scenario guide](demo/README.md) · [Viewer and execution management](docs/VIEWER.md)

The mTLS scenario uses the Go Temporal Server, two application client identities and a viewer management certificate. See the [native authorization walkthrough](docs/MTLS_DEMO.md) for setup and the client permission matrix.

## npm commands

See the [npm command reference](docs/NPM_COMMANDS.md) for all scripts, supported arguments, and viewer workspace commands.

## Place new work

```sh
npm run inspect:workers
npm run inspect:workers -- latency-sensitive-requests
npm run inspect:queues -- activity configureMailbox
npm run inspect:queues -- workflow provisionGroupMailboxWorkflow
```

The inventory comes from the worker definitions. It shows what each deployment registers and which routes are eligible. If a caller omits placement, the start or activity helper applies the default. Selecting a different worker requires that worker to register the type.

Look at the existing pool's queue wait, task durations, slot occupancy, Pod resources and burst windows before adding a registration. Test the new work with the existing traffic. Use a different deployment if their scaling or latency needs warrant separate capacity. [Worker architecture](docs/ARCHITECTURE.md) · [Observability](docs/OBSERVABILITY.md)

## Build and release

```sh
npm run build:production -- latency-sensitive-requests
npm run release:stage -- latency-sensitive-requests ../latency-sensitive-requests-release
```

The staged artifact contains that worker's bundle and runtime dependencies, a Dockerfile and its Kubernetes Deployment example. Use `bulk` to build or stage the other worker. The viewer and the optional native mTLS Temporal Server also stage separately. The production worker requires bindings for the real mailbox provider ports. The local demo binds the simulator through the same worker registrations. [Deployment guide](docs/DEPLOYMENT.md)

Dependency pins include Temporal SDK `1.24.0` and `@tailwindcss/vite` `4.3.5`. See the [dependency inventory](config/dependency-versions.json), [migration notes](docs/WORKER_MIGRATION.md) and [validation](VALIDATION.md).

## Demo inventory and pacing

See [demo/README.md](demo/README.md) for all 16 runnable scenarios, each with its own walkthrough. Demo Activities default to cancellable asynchronous 15–30 second targets so graph execution, parallel branches and resets are visible. Set `DEMO_PACING_PROFILE=fast` for quick checks; production workers remain unpaced.
