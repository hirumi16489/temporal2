# Native Temporal authorization validation

Validated on 24 November 2026 with Node.js 24.22.3, Go 1.26.10, Temporal Server 1.32.2 and Temporal TypeScript SDK 1.24.0.

- Go authorization tests, 22 Node unit and tooling tests, four viewer component tests, and six standard integration tests passed.
- The native mTLS integration passed all 15 policy matrix checks. It confirmed with a separate reader that denied starts created no executions.
- The staged Go binary launched through the secure demo command with both workers. The viewer returned the two allowed executions and their histories, and the stack stopped cleanly.
- The staged binary loaded self-hosted YAML with a local SQLite database and enforced certificate identity. It rejected a frontend configured without required client certificates. Production persistence, certificate provisioning and cluster deployment remain environment-specific.

## Earlier grouped source layout validation

Validated on 24 November 2026. A clean build passed 23 unit/tool/server tests, four viewer component tests, seven native Temporal integration tests and the Chromium browser test. A fresh targeted build staged the latency-sensitive worker independently. The staged release installed from its lockfile and reached its provider-binding check through the relocated entry point.

Both worker definitions resolve to the moved source modules. Their queues, registered type names and slot settings match the previous release. Both Kubernetes manifests reference the relocated worker entry point.

## Earlier worker deployment layout validation

Validated on 24 November 2026 with Node.js 24.22.3 and Temporal SDK 1.24.0.

- The root checks passed, including 23 unit/tool/server tests and four viewer component tests. Seven native Temporal integration tests passed. The live Playwright browser test passed with Chromium 153.
- Both mixed workers ran their declared workflows and activities against native Temporal. The isolation test held both bulk activity slots while the interactive workflow completed. The separate-process CLI demo completed, and each worker returned HTTP 200 from its readiness endpoint while running.
- Separate workflow bundles were built from their worker registrations. A clean targeted interactive build produced no bulk workflow bundle or demo output. Release staging refused a stale workflow bundle after its registration metadata changed.
- The two worker, viewer and access-gateway artifacts staged independently. Production dependencies installed in the staged worker and gateway directories from their locks. Staged worker artifacts exclude the other workflow bundle and demo code.
- The OTLP test received labelled Workflow Task and Activity Task metrics from the new worker runtime. Recovery after permission repair, persisted local histories, mTLS client segregation and viewer execution details passed their native tests.
- The Kubernetes Deployment manifests passed YAML and wiring checks for their selectors, single worker container, command, arguments and readiness port. The image build and Kubernetes rollout require a container registry, a cluster and real mailbox provider bindings. The current production entry point fails closed before polling until those bindings are supplied.

## Earlier reference layout validation

Validated on 24 November 2026 with Node.js 24.22.3, the pinned npm dependencies, and the native Temporal development service. The reorganized reference passed formatting, lint, architecture and build checks, 24 unit/tool/server tests, 4 viewer component tests, and 7 real Temporal integrations.

- The external launcher exported workflow and personal activity metrics to a local OTLP/HTTP receiver. The integration also verified explicit workflow concurrency, activity capacity reload, activity SDK logs with task tokens removed, and graceful shutdown.
- A clean source extraction built the production targets and staged the workflow worker, activity worker, viewer, and access gateway independently. The production build did not generate demo output.
- The staged workflow worker and viewer launched from their release directories. The production activity host reported `ExternalAdapterNotConfigured` with no real provider bound. The isolation scenario completed using the staged workflow worker and two separately hosted simulated activity pools.
- The Playwright browser test passed with Chromium 153 supplied through `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. It followed a real live execution through pause, resume, payload inspection, and completion.
- The Temporal SDK, Tailwind/Vite and all other third-party lockfile entries match the dependency-compatible baseline.

## Earlier dependency-compatible rebuild

Validated on 19 November 2026, Linux x64, Node.js 24.22.3 and npm 11.9.0. Requested direct dependency versions are pinned in all workspace manifests and the regenerated root lockfile; see `config/dependency-versions.json`. All declared Temporal SDK dependencies are exactly 1.24.0. Internal workspace identities remain 0.8.0.

## Verified on this dependency set

- Dependency installation and a clean TypeScript 6.0.3 build of all seven workspaces, tools, integration sources and UI tests. The domain/application core also compiles without Node ambient types.
- Workflow sandbox bundling with Temporal 1.24.0 and a production viewer build with Vite 8.3.8, React plugin 6.2.1, React 19.3.0 and Tailwind 4.3.5.
- ESLint 10.15.0 and architecture checks for all seven workspaces.
- 24 unit/domain/service/tool/server tests, 4 DOM tests on Vitest 5.0.2 and jsdom 31.0.1, and 7 real Temporal/server integrations: **35 passing tests**.
- The external-server launcher starts separate apps, reloads capacity changes using Chokidar 6.0.0 and shuts down cleanly. The managed launcher starts the native CLI and preserves completed execution history across a restart.
- Personal/room/group workflows, durable waiting, transient retries, idempotency after lost responses, permanent failure and reserved personal capacity during standard saturation.
- Reset after JSON permission repair: prepare/provision/readiness execute once, configuration twice, with the original failed run retained.
- Real two-client gateway mTLS: all 15 positive/negative checks pass, including certificate-derived identity, workflow segregation, ownership, namespace, queue, spoofed metadata, blocked API paths, and server certificate verification.
- Real viewer HTTP API serves built assets and running activity input/output, retries and terminal history. DOM tests cover live refresh, pause/recovery, reused-node styling, source-run link and viewport preservation with a stubbed canvas.
- Compiled Tailwind output includes the custom theme colors, class-based dark variant, animation utilities and graph styles. Utility renames preserve prior shadow/outline intent.

## Notes from the earlier dependency-compatible rebuild

The browser test was attempted with Playwright 1.65.1 and installed Chromium. Chromium failed before any page opened because the environment rejects its Unix socket creation (`socket() failed: Operation not permitted`). No restriction was bypassed. Full browser/canvas rendering and visual parity remain unverified; run `npm run test:browser` on a compatible host after installing an approved browser. Windows/macOS native execution and offline dependency transport have not been executed here.

Vite reports an asset chunk larger than 500 kB and the Tailwind Vite plugin reports a CSS sourcemap warning. The build succeeds; JavaScript source maps are emitted, but CSS source maps from that plugin are not guaranteed. Autoprefixer 7.2.6 is kept solely to match the requested dependency inventory and is not run in the PostCSS pipeline; its old transitive Browserslist package may emit a deprecation notice during installation.

Native integration service observed: CLI 1.10.1, Temporal Server 1.32.2 and UI 2.56.4. SDK and server versions are separate. This validates SDK 1.24.0 against that local service, not against every remotely deployed version.

In that version, the mTLS gateway enforced access before forwarding requests to a trusted backend. The gateway deployment depended on network isolation. Enterprise outbound adapters and production deployment settings are environment-specific.

The fixed graph uses explicit presentation metadata; child-workflow subgraphs, custom codecs and comprehensive per-attempt timelines remain outside the current viewer. Independent release staging assertions pass as part of the unit/tool suite; previously executed isolated-host deployment checks were performed on the earlier dependency set and are not claimed for this rebuild.
