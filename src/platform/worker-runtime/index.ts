import { createServer } from 'node:http';
import { hostname } from 'node:os';
import { inspect } from 'node:util';
import {
  DefaultLogger,
  NativeConnection,
  Runtime,
  type MetricsExporterConfig,
  type Worker,
} from '@temporalio/worker';
import { temporalConnectionSettings } from '../connection/index';

export const temporalSettings = temporalConnectionSettings;

export async function runWorkerHost(
  deployment: string,
  factory: (connection: NativeConnection, namespace: string) => Promise<Worker>,
) {
  const settings = temporalSettings();
  const metricsUrl = process.env.TEMPORAL_METRICS_OTLP_HTTP_URL;
  let metrics: MetricsExporterConfig | undefined;
  if (metricsUrl) {
    const url = new URL(metricsUrl);
    if (!['http:', 'https:'].includes(url.protocol))
      throw new Error('TEMPORAL_METRICS_OTLP_HTTP_URL must be an HTTP(S) URL');
    metrics = {
      otel: { url: url.href, http: true },
      globalTags: {
        worker_deployment: deployment,
        worker_instance: hostname() + ':' + process.pid,
      },
    };
  }
  const logger = new DefaultLogger('INFO', ({ level, message, meta, timestampNanos }) => {
    const fields = { ...meta };
    delete fields.taskToken;
    const timestamp = new Date(Number(timestampNanos / 1_000_000n)).toISOString();
    const details = Object.keys(fields).length
      ? ' ' + inspect(fields, { breakLength: Infinity })
      : '';
    process.stderr.write(`${timestamp} [${level}] ${message}${details}\n`);
  });
  Runtime.install({ logger, telemetryOptions: { metrics } });
  let worker: Worker | undefined;
  const healthPort = process.env.WORKER_HEALTH_PORT;
  const server = healthPort
    ? createServer((request, response) => {
        response.statusCode =
          request.url === '/ready' ? (worker?.getState() === 'RUNNING' ? 200 : 503) : 404;
        response.end();
      })
    : undefined;
  if (server) {
    const port = Number(healthPort);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535)
      throw new Error('WORKER_HEALTH_PORT must be a valid TCP port');
    await new Promise<void>((ready, fail) => {
      server.once('error', fail);
      server.listen(port, '0.0.0.0', ready);
    });
  }
  try {
    const connection = await NativeConnection.connect({
      address: settings.address,
      tls: settings.tls,
    });
    try {
      worker = await factory(connection, settings.namespace);
      await worker.run();
    } finally {
      await connection.close();
    }
  } finally {
    server?.close();
  }
}
