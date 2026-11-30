import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Connection } from '@temporalio/client';
import { temporalServerEntry } from './temporal-server.mjs';

export function localServerOptions(env = process.env) {
  if (
    env.TEMPORAL_TLS_ENABLED === 'true' ||
    env.TEMPORAL_TLS_CA_FILE ||
    env.TEMPORAL_TLS_CLIENT_CERT_FILE ||
    env.TEMPORAL_TLS_CLIENT_KEY_FILE
  )
    throw new Error(
      'Managed native development server has no TLS listener; use dev:external for native TLS, or the separate native security demo.',
    );
  const address = env.TEMPORAL_ADDRESS ?? 'localhost:7233';
  const match = /^(localhost|127\.0\.0\.1):(\d+)$/.exec(address);
  if (!match)
    throw new Error(
      'Managed Temporal requires localhost:<port> or 127.0.0.1:<port>. Use npm run dev:external for an existing server.',
    );
  const port = Number(match[2]);
  const uiPort = Number(env.TEMPORAL_UI_PORT ?? 8233);
  for (const value of [port, uiPort])
    if (!Number.isInteger(value) || value < 1 || value > 65535)
      throw new Error('Invalid Temporal port');
  if (port === uiPort) throw new Error('Temporal service and UI ports must differ');
  const database = resolve(env.TEMPORAL_DB_FILE ?? '.data/temporal.db');
  return {
    executable: env.TEMPORAL_CLI_PATH || 'temporal',
    address,
    database,
    args: [
      'server',
      'start-dev',
      '--ip',
      '127.0.0.1',
      '--port',
      String(port),
      '--ui-ip',
      '127.0.0.1',
      '--ui-port',
      String(uiPort),
      '--db-filename',
      database,
      '--namespace',
      env.TEMPORAL_NAMESPACE ?? 'default',
      // The local priority demonstration compares dispatches within one partition.
      '--dynamic-config-value',
      'matching.numTaskqueueReadPartitions=1',
      '--dynamic-config-value',
      'matching.numTaskqueueWritePartitions=1',
    ],
  };
}

export function securityDemoOptions(env = process.env) {
  const address = env.SECURITY_SERVER_ADDRESS ?? '127.0.0.1:7443';
  const frontend = /^(?:127\.0\.0\.1|localhost):(\d+)$/.exec(address);
  if (!frontend) throw new Error('SECURITY_SERVER_ADDRESS must be a loopback address and port');
  const ui = Number(env.SECURITY_UI_PORT ?? 8244);
  const viewer = Number(env.SECURITY_VIEWER_PORT ?? 7532);
  const simulator = Number(env.SECURITY_SIMULATOR_PORT ?? 3002);
  const ports = [Number(frontend[1]), ui, viewer, simulator];
  if (
    ports.some((port) => !Number.isInteger(port) || port < 1 || port > 65535) ||
    new Set(ports).size !== ports.length
  )
    throw new Error('Security demo ports must be valid and distinct');
  const namespace = env.TEMPORAL_NAMESPACE ?? 'default';
  const directory = resolve(env.SECURITY_DEMO_DIR ?? '.data/security-native');
  const credentials = (name) => resolve(directory, name);
  const executable = resolve(env.TEMPORAL_SERVER_BINARY || temporalServerEntry);
  if (!existsSync(executable))
    throw new Error('Run npm run build:temporal-server to build the mTLS server');
  if (!existsSync(credentials('policy.json')))
    throw new Error('Run npm run demo -- security setup to create the demo PKI and policy');
  if (!existsSync(credentials('viewer.crt')) || !existsSync(credentials('viewer.key')))
    throw new Error('Run npm run demo -- security setup to configure the viewer certificate');
  return {
    executable,
    address,
    namespace,
    args: ['--demo-dir', directory, '--listen', address, '--ui-port', String(ui)],
    tls: {
      serverNameOverride: 'localhost',
      serverRootCACertificate: readFileSync(credentials('ca.crt')),
      clientCertPair: {
        crt: readFileSync(credentials('worker.crt')),
        key: readFileSync(credentials('worker.key')),
      },
    },
    children: {
      TEMPORAL_ADDRESS: address,
      TEMPORAL_NAMESPACE: namespace,
      TEMPORAL_TLS_ENABLED: 'true',
      TEMPORAL_TLS_SERVER_NAME: 'localhost',
      TEMPORAL_TLS_CA_FILE: credentials('ca.crt'),
      TEMPORAL_TLS_CLIENT_CERT_FILE: credentials('worker.crt'),
      TEMPORAL_TLS_CLIENT_KEY_FILE: credentials('worker.key'),
      TEMPORAL_UI_URL: 'http://127.0.0.1:' + ui,
      VIEWER_HOST: '127.0.0.1',
      VIEWER_ENABLE_WRITE_ACTIONS: 'true',
      VIEWER_PORT: String(viewer),
      MAILBOX_TEST_PORT: String(simulator),
      MAILBOX_TEST_BACKEND_URL: 'http://127.0.0.1:' + simulator,
      MAILBOX_TEST_STATE_FILE: credentials('simulator.json'),
      MAILBOX_TEST_PERMISSIONS_FILE: credentials('permissions.json'),
    },
  };
}

export function spawnSecureTemporal(options) {
  const child = spawn(options.executable, options.args, { stdio: ['ignore', 'pipe', 'pipe'] });
  child.on('error', (error) =>
    console.error('Cannot start the mTLS Temporal Server: ' + error.message),
  );
  return child;
}

export function spawnTemporal(env = process.env) {
  const options = localServerOptions(env);
  mkdirSync(dirname(options.database), { recursive: true });
  const child = spawn(options.executable, options.args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  // Attach immediately so a missing executable never becomes an uncaught event.
  child.on('error', (error) =>
    console.error(
      `Cannot start Temporal: ${error.message}. Install the official Temporal CLI on PATH, or set TEMPORAL_CLI_PATH to its executable. See README.md.`,
    ),
  );
  return child;
}

export async function waitForTemporal(child, address, isClosing = () => false, tls) {
  let failure;
  const failed = (error) => {
    failure = error;
  };
  child.on('error', failed);
  try {
    const deadline = Date.now() + 30_000;
    while (!isClosing()) {
      if (failure) throw failure;
      if (child.exitCode !== null || child.signalCode !== null)
        throw new Error(
          'Temporal exited before becoming ready. Check its logs for occupied ports or database errors.',
        );
      try {
        const connection = await Connection.connect({ address, tls, connectTimeout: '1 second' });
        await connection.close();
        // Do not accept another service on an occupied port while our child fails.
        await new Promise((done) => setTimeout(done, 200));
        if (child.exitCode !== null || child.signalCode !== null)
          throw new Error('Managed Temporal failed to start');
        return;
      } catch (error) {
        if (Date.now() >= deadline)
          throw new Error(`Temporal did not become ready at ${address}: ${error.message}`, {
            cause: error,
          });
        await new Promise((done) => setTimeout(done, 100));
      }
    }
  } finally {
    child.off('error', failed);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { existsSync } = await import('node:fs');
  if (existsSync('.env')) process.loadEnvFile('.env');
  const child = spawnTemporal();
  child.stdout.pipe(process.stdout);
  child.stderr.pipe(process.stderr);
  child.once('error', () => {
    process.exitCode = 1;
  });
  child.once('exit', (code, signal) => {
    process.exitCode = signal ? 0 : (code ?? 1);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => child.kill('SIGTERM'));
}
