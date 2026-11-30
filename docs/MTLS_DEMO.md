# Native Temporal mTLS authorization

This demo connects two TypeScript SDK clients directly to a self-hosted Temporal Server. Client A can start personal mailbox workflows. Client B can start room mailbox workflows. Both clients use the same Temporal namespace and present different certificates. A single viewer certificate grants inspection and execution management throughout that namespace.

## Where the checks happen

```mermaid
flowchart LR
    A["Client A certificate"] -->|mTLS| T["Temporal frontend"]
    B["Client B certificate"] -->|mTLS| T
    W["Worker certificate"] -->|mTLS| T
    V["Viewer certificate"] -->|mTLS| T
    T --> C["ClaimMapper"]
    C --> P["Authorizer"]
    P -->|Allowed API call| S["Temporal services"]
```

Temporal's frontend verifies the client certificate against its trusted CA. The Go `ClaimMapper` checks the verified leaf fingerprint and maps it to a principal. The `Authorizer` checks the principal against the actual Temporal API request before it executes. The entry point registers both hooks with the upstream server dependency. [Go entry point](../src/platform/temporal-server/main.go) · [Authorization policy](../src/platform/temporal-server/policy.go) · [Temporal server options](https://docs.temporal.io/references/server-options#withauthorizer)

| Identity        | Allowed scope                                                                                                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Client A or B   | Start explicitly named workflow types on their configured queues. Describe, read history, and query executions under their own reserved ID prefix.                                                                       |
| Workflow worker | Poll queues, report task results, and access the workflow metadata it needs in the configured namespace.                                                                                                                 |
| Workflow viewer | List, describe, count, read history and query executions. Start workflows on configured type/queue pairs, reset, cancel and terminate runs, and pause, unpause and reset pending activities in the configured namespace. |
| Temporal system | Trusted credentials for Temporal's own system worker. Store separately from application credentials.                                                                                                                     |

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

Open the [execution viewer](http://127.0.0.1:7532) and search for the workflow IDs printed by the matrix. The embedded Temporal UI backend connects to Temporal with `viewer.crt` and `viewer.key`. Management controls are enabled in this scenario. The viewer can manage either client's executions within the policy namespace. The matrix tests allowed runs, denied cross-client calls, namespace/queue restrictions, client certificate verification, and blocked mutations. Check the server's authorization log for the principal, API, and decision.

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

Run `npm run demo -- security setup` again when upgrading an existing demo. Setup adds `viewerWorkflowTaskQueues` if missing. If the policy still has the old reader binding, setup also issues the viewer certificate and replaces the binding in `policy.json`. The old certificate loses authorization, and the existing database and simulator state are preserved.

Use a fresh demo directory when renewing expired certificates or switching the namespace. The original `npm run dev` command is the ordinary local CLI stack. The secure demo uses its own ports and data.

## Stage the self-hosted binary

```sh
npm run build:temporal-server
npm run release:stage -- temporal-server ../temporal-server-release
```

For a self-hosted deployment, start the staged binary with `--config <temporal.yaml> --policy <policy.json>`. Supply a Temporal configuration with your persistence backend and frontend mTLS, a deployment-specific CA, and a policy with your certificate fingerprints. Configure `global.tls.systemWorker` with the system worker certificate and include its fingerprint in the policy when it connects to the authenticated frontend. Use the included sample policy as a schema. The staged Dockerfile expects a Linux binary. Build for the target platform before making the image. The `--demo-dir` mode is for local SQLite testing. [Example policy](../config/security/policy.example.json) · [Temporal service configuration](https://docs.temporal.io/references/service-configuration)

## Configure the viewer on a dev server

The custom graph viewer already uses Temporal Web UI's HTTP API. The Web UI backend presents the viewer certificate to the native Temporal frontend.

```mermaid
sequenceDiagram
    participant B as Browser
    participant V as Graph viewer
    participant U as Temporal UI backend
    participant T as Temporal frontend
    B->>V: Inspect or manage an execution
    V->>U: Native HTTP API request
    U->>T: gRPC with viewer certificate (mTLS)
    T->>T: ClaimMapper and Authorizer
    T-->>U: Authorized execution response
    U-->>V: JSON response
    V-->>B: Graph and controls
```

1. Obtain a dedicated client certificate and private key issued by a CA trusted by the Temporal frontend. Verify its SHA-256 fingerprint with:

   ```sh
   openssl x509 -in viewer.crt -noout -fingerprint -sha256
   ```

   Put the fingerprint value into `viewerCertificateFingerprints` in your server policy and deploy/restart the pinned Go server with that policy. Remove the obsolete `readerCertificateFingerprints` binding when migrating an existing deployment. Use a new viewer credential rather than elevating an existing reader certificate.

2. Configure the standard Temporal Web UI service with the viewer's CA, certificate, private key and verified frontend hostname. An [example UI environment](../config/security/viewer-ui.env.example) is included. These are the official Web UI variables for its outbound TLS connection. Mount the certificate files through your deployment's secret mechanism. [Temporal Web UI TLS settings](https://docs.temporal.io/references/web-ui-environment-variables#tls-variables)

3. Stage and deploy the graph viewer with:

   ```sh
   npm run build:production
   npm run release:stage -- viewer ../viewer-release
   ```

   Use the [example viewer environment](../config/security/viewer.env.example) to point it to the private Temporal UI backend and enable its actions. Adjust the service addresses, namespace and certificate paths to your environment. The graph viewer accesses only the HTTP service; the viewer's private key is mounted in the Temporal UI backend.

The viewer role authorizes the execution operations supported by the graph viewer across the policy namespace. Set `viewerWorkflowTaskQueues` to the workflow types and queues that this identity may start. Client starts continue to use their own workflow, queue, and ID-prefix permissions. Viewer mutations, including starts, are recorded in the server authorization audit with the workflow ID.

Human authentication to the viewer is a separate SSO/IdP responsibility. Until that layer is implemented, use the viewer and its privileged HTTP backend within the authorized development network. A browser user accessing the graph viewer acts through the single service identity.

Run `npm run test:security` for the Go policy tests and the integration test. The integration test connects both clients, workers and the viewer's HTTP backend to Temporal's own mTLS frontend. It exercises workflow starts, the six actions on existing runs, reset lineage, the old reader migration, and the viewer's namespace boundary. [Go policy tests](../src/platform/temporal-server/policy_test.go) · [Native mTLS integration test](../test/security/mtls-segregation.test.mjs)

## Presentation pacing and simultaneous clients

Demo-worker attempts default to asynchronous 15–30 second targets. The matrix
awaits allowed workflows in order, then performs denial checks. To show both
clients running at once, use two terminals with `security client-a personal` and
`security client-b room`, and open their runs in the security viewer. Configure
`DEMO_PACING_PROFILE` and optional duration overrides before starting the workers.
See [scenario inventory](../demo/README.md).

The custom graph viewer uses `TEMPORAL_UI_URL` as its HTTP API upstream, not only
as a navigation link. A remote deployment needs a running Temporal UI backend
configured with the viewer mTLS identity. The custom Go binary currently embeds
that UI only in `--demo-dir` mode. See [remote configuration](REMOTE_SECURITY_CONFIG.md).
