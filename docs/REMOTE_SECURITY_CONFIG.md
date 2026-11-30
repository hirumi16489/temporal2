# Remote Temporal mTLS configuration

These files target the custom `temporal-mtls` server in the reference repository,
not the official `temporal server start-dev` command. No source changes are included.
This is a single-machine SQLite PoC configuration with remote client connections.
It is not a production persistence or multi-node configuration.

## Add to the repository

Copy `config/security/` into the repository. Keep the `.example` files in Git.
Create local working copies named `temporal.remote.yaml` and `policy.json`.
Do not commit private keys, live database files, or deployment-specific secrets.

## Server files and paths

Launch the binary from a deployment directory containing:

- `config/security/temporal.remote.yaml`
- `config/security/policy.json`
- `certs/ca.crt`, `certs/server.crt`, `certs/server.key`
- `certs/system.crt`, `certs/system.key`
- `data/temporal.db` (initialized, see below)

The binary may reside elsewhere. YAML certificate and database paths resolve from
its working directory. Use absolute paths instead if running as a service.
The server does not need client-a, client-b, worker, or viewer private keys.

## Initialize a NEW PoC database before copying it

The existing `--config` mode loads configuration but DOES NOT initialize SQLite
schemas or create a namespace. An empty database file is not sufficient.
Do not assume the existing CLI's database is compatible with the custom binary.

Use the existing project demo mode on the build machine to initialize a fresh
SQLite database with exactly the same binary version:

1. Run `npm run demo -- security setup` at the repository root. This creates
   `.data/security-native` certificates and a policy. Existing certificates must
   still be valid (the generated certificates expire after seven days).
2. Start the custom binary using the following command and wait until it reports
   readiness. This creates the SQLite schema and the `default` namespace:

   Windows PowerShell:

   ```powershell
   .\build\temporal-server\temporal-mtls.exe --demo-dir .data/security-native --listen 127.0.0.1:7443
   ```

   Linux:

   ```bash
   ./build/temporal-server/temporal-mtls --demo-dir .data/security-native --listen 127.0.0.1:7443
   ```

3. Stop it cleanly with Ctrl+C before copying database files. Do not copy a live
   SQLite database. If any `temporal.db-wal` / `temporal.db-shm` files remain,
   preserve them with the database instead of discarding them.
4. Copy `.data/security-native/temporal.db` to the server's `data/temporal.db`.
   Copy `ca.crt`, `server.crt/key`, and `system.crt/key` into `certs/`.
   Copy the generated `policy.json` to `config/security/policy.json`.
5. Replace the LOCALHOST-ONLY generated server certificate with a serverAuth
   certificate signed by the same trusted CA and containing the remote DNS name
   (or IP when connecting by IP) in its Subject Alternative Name extension.
   The generated certificate alone will NOT work for the remote hostname.
   Keep the CA private key on the issuing machine, not on the deployed server.

This produces a fresh demo environment; it does not migrate previous CLI runs.
If you already initialized a database through this custom binary, reuse that
stopped database and its matching policy/certificates instead.

## Edit the server YAML

Replace every `temporal.example.internal` with the actual server DNS name.
Set certificate and database paths as needed. `serverName` must match a SAN in
`server.crt`; DNS must resolve for remote clients. The internal system connection
uses 127.0.0.1 and validates the certificate against that configured DNS name.
Keep `numHistoryShards: 1` for the database created by this project's demo mode.
Do not change it for an existing database.

The frontend listens on all interfaces on 7233 and requires a trusted client
certificate. Internal services remain on loopback. Permit client access to 7233
in the server firewall. Keep the internal service/membership ports private.

## Configure authorization

Prefer the generated policy from setup because it already contains fingerprints.
The included example is a template and deliberately WILL NOT start until all
REPLACE_WITH placeholders are replaced with real SHA-256 certificate fingerprints.

To inspect a certificate fingerprint:

```bash
openssl x509 -in client-a.crt -noout -fingerprint -sha256
```

Copy just the hex fingerprint after `=`; colon separators are accepted.
The authorizer uses the certificate fingerprint, not its CN or SAN, as identity.
Certificate renewal changes the fingerprint and requires updating the policy.

- Client A may start personal mailbox workflows on the interactive queue with
  workflow IDs prefixed `mailbox-client-a-`.
- Client B may start room mailbox workflows on the bulk queue with workflow IDs
  prefixed `mailbox-client-b-`.
- Worker certificates authorize worker operations in the configured namespace.
- Viewer certificates are TRUSTED OPERATORS with namespace-wide viewing and
  reset/cancel/terminate permissions, plus starts on the configured routes.
- System certificates authorize Temporal's internal system worker. Keep this
  identity separate from application clients.

Use distinct client A, client B, worker, viewer, and system certificates. Restart
this custom server after changing the policy: it is loaded at startup.

## Launch on the remote server

Stop the existing `start-dev` process first if it uses port 7233.
From the deployment working directory:

Windows PowerShell:

```powershell
.\temporal-mtls.exe --config ./config/security/temporal.remote.yaml --policy ./config/security/policy.json
```

Linux:

```bash
./temporal-mtls --config ./config/security/temporal.remote.yaml --policy ./config/security/policy.json
```

Copy the binary built for the destination OS and architecture. The destination
needs no Go modules or Go compiler; ensure any required OS runtime libraries are
available for that build.

## Applications and UI

Use `config/security/remote-client.env.example` for application connection settings. Supply each
process with the appropriate identity: worker certs to workers, viewer certs to
the viewer backend, and each client's own certs to its SDK connection. Each client
needs its own private key/certificate and the trusted server CA.

Run the project with `npm run dev:external` so it uses this remote server.
The project must already be built/installed as required by its existing scripts.

The current custom binary DOES NOT start its embedded UI in `--config` mode;
`--ui-port` is supported only with `--demo-dir`. Deploy a separate UI configured
with a trusted viewer client certificate if you need the native Temporal UI.
`TEMPORAL_UI_URL` supplies the graph viewer HTTP API upstream as well as native UI links. It must point to a running Temporal UI backend; setting the URL does not start it. The graph viewer cannot load live executions if that upstream is absent.
The project's own workflow viewer remains a separate application.

## Validation performed

The policy JSON and flag names were checked against the supplied reference
repository, including its fingerprint-based authorizer and SQLite demo setup.
The templates were checked for valid syntax locally. No remote server startup or
end-to-end TLS validation was performed; deployment-specific certificates, paths,
networking, and the compiled server must be checked on the target machine.
