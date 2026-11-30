# Native Temporal mTLS authorization

This demo connects two TypeScript SDK clients directly to a self-hosted Temporal Server. Client A can start personal mailbox workflows. Client B can start room mailbox workflows. Both clients use the same Temporal namespace and present different certificates.

## Where the checks happen

```mermaid
flowchart LR
    A["Client A certificate"] -->|mTLS| T["Temporal frontend"]
    B["Client B certificate"] -->|mTLS| T
    W["Worker certificate"] -->|mTLS| T
    T --> C["ClaimMapper"]
    C --> P["Authorizer"]
    P -->|Allowed API call| S["Temporal services"]
```

Temporal's frontend verifies the client certificate against its trusted CA. The Go `ClaimMapper` checks the verified leaf fingerprint and maps it to a principal. The `Authorizer` checks the principal against the actual Temporal API request before it executes. The entry point registers both hooks with the upstream server dependency. [Go entry point](../src/platform/temporal-server/main.go) · [Authorization policy](../src/platform/temporal-server/policy.go) · [Temporal server options](https://docs.temporal.io/references/server-options#withauthorizer)

| Identity        | Allowed scope                                                                                                                                      |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client A or B   | Start explicitly named workflow types on their configured queues. Describe, read history, and query executions under their own reserved ID prefix. |
| Workflow worker | Poll queues, report task results, and access the workflow metadata it needs in the configured namespace.                                           |
| Workflow reader | List, describe and read history in the configured namespace. The demo UI uses this certificate.                                                    |
| Temporal system | Trusted credentials for Temporal's own system worker. Store separately from application credentials.                                               |

Client identity comes from the verified certificate chain. Missing credentials, unknown pins, mismatched routes and APIs outside the role's permissions are rejected. The policy accepts several pins per identity for certificate rotation. Workflow ID prefixes are reserved to keep client ownership disjoint.

## Run locally

Use Node.js and npm, Go 1.26.10 or later, and OpenSSL. Set `TEMPORAL_GO_EXECUTABLE` or `OPENSSL_PATH` when the tool is installed outside PATH. The Go module pins Temporal Server `v1.32.2`. Go fetches it and its dependencies through the configured `GOPROXY`.

```sh
npm ci
npm run build
npm run build:temporal-server
npm run demo -- security setup
npm run dev:security
```

The launcher starts the Go Temporal Server with an isolated SQLite database, connects both worker pools over mTLS, and starts the isolated simulator and viewer. Leave it running and execute the matrix in a second terminal.

```sh
npm run demo -- security
```

Open the [execution viewer](http://127.0.0.1:7532) and search for the workflow IDs printed by the matrix. The viewer's loopback HTTP backend connects to Temporal with the reader certificate. The matrix tests allowed runs, denied cross-client calls, namespace/queue restrictions, client certificate verification, and blocked mutations. Check the server's authorization log for the principal, API, and decision.

Use individual calls when demonstrating a permission:

```sh
npm run demo -- security client-a personal
npm run demo -- security client-a room
npm run demo -- security client-b room
```

| Environment setting       | Default                 |
| ------------------------- | ----------------------- |
| `SECURITY_DEMO_DIR`       | `.data/security-native` |
| `SECURITY_SERVER_ADDRESS` | `127.0.0.1:7443`        |
| `SECURITY_UI_PORT`        | `8244`                  |
| `SECURITY_VIEWER_PORT`    | `7532`                  |
| `SECURITY_SIMULATOR_PORT` | `3002`                  |

Use a fresh demo directory when renewing expired certificates or switching the namespace. The original `npm run dev` command is the ordinary local CLI stack. The secure demo uses its own ports and data.

## Stage the self-hosted binary

```sh
npm run build:temporal-server
npm run release:stage -- temporal-server ../temporal-server-release
```

For a self-hosted deployment, start the staged binary with `--config <temporal.yaml> --policy <policy.json>`. Supply a Temporal configuration with your persistence backend and frontend mTLS, a deployment-specific CA, and a policy with your certificate fingerprints. Configure `global.tls.systemWorker` with the system worker certificate and include its fingerprint in the policy when it connects to the authenticated frontend. Use the included sample policy as a schema. The staged Dockerfile expects a Linux binary. Build for the target platform before making the image. The `--demo-dir` mode is for local SQLite testing. [Example policy](../config/security/policy.example.json) · [Temporal service configuration](https://docs.temporal.io/references/service-configuration)

Run `npm run test:security` for the Go policy tests and the integration test. The integration test connects both clients and workers to Temporal's own mTLS frontend. [Go policy tests](../src/platform/temporal-server/policy_test.go) · [Native mTLS integration test](../test/security/mtls-segregation.test.mjs)
