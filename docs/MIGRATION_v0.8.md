# v0.7 → v0.8

This page records the earlier gateway layout. See the [native mTLS walkthrough](MTLS_DEMO.md) for the current authorization setup.

v0.8 adds one optional deployable application: `apps/temporal-access-gateway`. There are now seven workspaces. Existing workflow types, activity names, mailbox DTOs and queue identities are unchanged.

The shared platform library adds `/access` for generic workflow access policy and `/connection` for verified native SDK TLS settings. Worker hosts and request clients consume the common connection configuration; defaults remain unchanged for the ordinary local stack. Configured client certificate/key pairs must be complete. Explicit TLS disablement with supplied credentials fails rather than falling back to plaintext.

The native managed development launcher refuses TLS variables it cannot serve. Use an existing native TLS Temporal endpoint with the external launcher, or leave backend TLS settings unset and use the separate gateway security scenario. `demo -- security setup`, `app:start -- access-gateway` and `demo -- security` are opt-in and do not change the default dev stack.

The new scenario enforces certificate identity and workflow policy in a gRPC gateway. It does not install a native Temporal Authorizer and does not make the development backend secure against trusted local processes. Read MTLS_DEMO.md before presenting it.

OpenSSL is required for certificate-generation/security integration tests. Local credentials are generated under ignored `.data/security` or a chosen directory, never shipped in source/staged releases. Install a portable OpenSSL executable or set OPENSSL_PATH if it is not on PATH. All existing build/dev/recovery commands remain available.

## Reference layout and commands

The reference layout uses `demo/` for the simulator, mock adapters, fixtures, and scenario runners. Automated suites stay under `test/`. Workspace manifests still describe deployment or dependency boundaries.

| In the compatible ZIP                                      | In the reference layout                                                             |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `npm run start:external`                                   | `npm run dev:external -- --no-watch`                                                |
| `npm run start:workflows`                                  | `npm run app:start -- workflow-worker`                                              |
| `npm run start:activities:production -- personal`          | `npm run app:start -- activity-worker personal`                                     |
| `npm run start:viewer` / `start:gateway`                   | `npm run app:start -- viewer` / `npm run app:start -- access-gateway`               |
| `npm run start:mock`                                       | `npm run demo -- start-simulator`                                                   |
| `npm run start:personal` / `start:standard`                | `npm run demo -- start-worker personal` / `npm run demo -- start-worker standard`   |
| `npm run demo:isolation` / `demo:recovery` / `demo:viewer` | `npm run demo -- isolation` / `npm run demo -- recovery` / `npm run demo -- viewer` |
| `npm run demo:repair -- <id>`                              | `npm run demo -- repair <id>`                                                       |
| `npm run demo:security:setup` / `demo:security`            | `npm run demo -- security setup` / `npm run demo -- security`                       |
| `npm run mailbox -- start <request.json>`                  | `npm run demo -- request start <request.json>`                                      |
| `npm run status -- <id>`                                   | `npm run demo -- status <id>`                                                       |

The standard npm entry points, `dev:external`, and release role names are available. Existing workflow and activity names, task queues, and dependency pins carry forward.
