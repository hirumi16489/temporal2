# npm command reference

Run these commands from the repository root after `npm ci`. Use `--` to pass arguments to a script, for example `npm run inspect:workers -- bulk`.

## Run the stack

| Command                                                                     | What it does                                                                                                                                                                                         |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                                               | Starts the local Temporal CLI server, both workers, the simulator, and the viewer. Watches source files and rebuilds on changes.                                                                     |
| `npm start`                                                                 | Starts the same local stack with source watching disabled.                                                                                                                                           |
| `npm run dev:external`                                                      | Starts the workers, simulator, and viewer against an existing Temporal service.                                                                                                                      |
| `npm run temporal:start`                                                    | Starts only the local Temporal CLI server.                                                                                                                                                           |
| `npm run dev:security`                                                      | Starts the secure demo with the custom Go Temporal Server, both workers, the simulator, and an mTLS-authenticated management viewer. See the [mTLS walkthrough](MTLS_DEMO.md) for certificate setup. |
| `npm run app:start -- worker <deployment>` or `npm run app:start -- viewer` | Starts an individual built app. Worker deployments are `latency-sensitive-requests` and `bulk`.                                                                                                      |
| `npm run demo -- <scenario>`                                                | Runs a demo scenario. Use `npm run demo -- help` for available scenarios, including the security commands.                                                                                           |

## Build and release

| Command                                             | What it does                                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run build`                                     | Builds the backend, demo, worker bundles, and viewer.                                                                                      |
| `npm run build:production`                          | Builds both production worker bundles and the viewer. Append `-- bulk` or `-- latency-sensitive-requests` to target one worker.            |
| `npm run build:temporal-server`                     | Compiles the self-hosted Go Temporal Server with native mTLS authorization.                                                                |
| `npm run release:stage -- <target> <new-directory>` | Stages `bulk`, `latency-sensitive-requests`, `viewer`, or `temporal-server` into a new directory outside the repo. Build the target first. |
| `npm run clean`                                     | Deletes the root `build/` directory, including the Go binary.                                                                              |

## Inspect workers and queues

| Command                                                 | What it does                                                                                                                 |
| ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `npm run inspect:workers`                               | Lists worker registrations, queues, and slot limits. Append `-- <deployment>` to inspect one worker's configuration as JSON. |
| `npm run inspect:queues -- <workflow\|activity> <type>` | Shows the default and eligible queues for a registered workflow or activity type.                                            |

```sh
npm run inspect:workers -- bulk
npm run inspect:queues -- activity configureMailbox
npm run inspect:queues -- workflow provisionGroupMailboxWorkflow
```

## Test and check

| Command                    | What it does                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm test`                 | Builds the project and runs the unit and viewer component suites.                                                         |
| `npm run test:unit`        | Runs unit, tooling, and viewer server tests.                                                                              |
| `npm run test:ui`          | Runs viewer component tests with Vitest.                                                                                  |
| `npm run test:integration` | Builds the project and runs the standard Temporal and viewer integration tests.                                           |
| `npm run test:browser`     | Runs the Playwright browser test. See [testing](TESTING.md) for setup.                                                    |
| `npm run test:security`    | Runs the Go policy tests, builds the custom server and the TypeScript project, and runs the native mTLS integration test. |
| `npm run check`            | Checks formatting and lint, builds the project, and runs unit and viewer component tests.                                 |
| `npm run ci`               | Runs `check` and the standard integration suite.                                                                          |
| `npm run typecheck`        | Checks TypeScript types.                                                                                                  |
| `npm run lint`             | Runs ESLint and checks source boundaries.                                                                                 |
| `npm run format:check`     | Checks formatting with Prettier.                                                                                          |
| `npm run format`           | Applies Prettier formatting to files.                                                                                     |

`npm run test:presentation` additionally builds and runs a real-server presentation
smoke test with fixed 15-second Activity attempts. It takes about two minutes and
is intentionally separate from the quick suites. See the [scenario inventory](../demo/README.md).

## Viewer workspace

| Command                            | What it does                                            |
| ---------------------------------- | ------------------------------------------------------- |
| `npm run build --workspace viewer` | Type-checks the viewer and builds its assets with Vite. |
| `npm run start --workspace viewer` | Starts the viewer's HTTP server.                        |
