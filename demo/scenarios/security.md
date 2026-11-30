# mTLS identity and workflow authorization matrix

## Run

Build the custom server, generate the local PKI, then start the dedicated stack:

```sh
npm run build:temporal-server
npm run build
npm run demo -- security setup
npm run dev:security
```

In another terminal:

```sh
npm run demo -- security
```

## Execution

Two separate client certificates use the same Temporal frontend. Client A starts personal workflows and Client B starts room workflows. The matrix rejects cross-starts, cross-reads, namespace/queue/ID bypasses, spoofed headers, disallowed mutations and invalid/unrecognized certificates.

## What to show

Start the dedicated security stack and open its management viewer (7532 by default), not the ordinary 7531 viewer. For simultaneous allowed runs, start npm run demo -- security client-a personal and npm run demo -- security client-b room in separate terminals. Inspect server ALLOW/DENY logs.

## Timing and configuration

Allowed workflows use the same 15–30 second pacing. The default matrix awaits its two allowed executions in order, then runs denial checks. These are estimates, not execution deadlines. On a demo worker each
Activity attempt independently chooses a target between 15 and 30 seconds; provider
execution time counts toward that target. Queue wait, retries and explicit holds can
make elapsed time longer. See [pacing and setup](../README.md#activity-pacing).

## Expected outcome

Two allowed executions reach READY; denied starts produce no workflow execution. Requires the custom Go server, OpenSSL and generated certificates.

See the [full certificate setup and security matrix](../../docs/MTLS_DEMO.md). The bundled setup uses localhost certificates; remote deployment requires suitable server SANs and TLS settings.

## Implementation

Scenario launcher: `demo/run.mjs`; scenario dispatch: `demo/src/scenarios/`.
Primary implementation: `demo/src/security/client.ts`. Faults and data are supplied by the demo
simulator/adapters; production handlers, services and workflow orchestration stay in use.

[All scenarios](../README.md)
