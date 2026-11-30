import { spawnSync } from 'node:child_process';
import { mkdirSync, existsSync, readFileSync, writeFileSync, chmodSync, renameSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { X509Certificate } from 'node:crypto';
import { WorkflowTypes } from '../../../src/mailbox/application/contracts/index';
import { workflowQueue, workflowStartCatalog } from '../../../src/routing/index';

const identities = [
  'server',
  'client-a',
  'client-b',
  'worker',
  'viewer',
  'system',
  'unknown-client',
];

function certificateFingerprint(directory: string, identity: string) {
  return new X509Certificate(
    readFileSync(join(directory, identity + '.crt')),
  ).fingerprint256.replaceAll(':', '');
}

function openssl(directory: string, args: string[]) {
  const executable = process.env.OPENSSL_PATH || 'openssl';
  const result = spawnSync(executable, args, { cwd: directory, encoding: 'utf8' });
  if (result.error) throw new Error('OpenSSL is required; install it on PATH or set OPENSSL_PATH');
  if (result.status !== 0)
    throw new Error('OpenSSL certificate generation failed: ' + result.stderr);
}

function issueIdentity(directory: string, id: string) {
  writeFileSync(
    join(directory, id + '.ext'),
    'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=' +
      (id === 'server' ? 'serverAuth' : 'clientAuth') +
      '\nsubjectAltName=' +
      (id === 'server' ? 'DNS:localhost,IP:127.0.0.1' : 'URI:spiffe://mailbox-demo/' + id) +
      '\n',
  );
  openssl(directory, [
    'req',
    '-new',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-subj',
    '/CN=' + id,
    '-keyout',
    id + '.key',
    '-out',
    id + '.csr',
  ]);
  openssl(directory, [
    'x509',
    '-req',
    '-in',
    id + '.csr',
    '-CA',
    'ca.crt',
    '-CAkey',
    'ca.key',
    '-CAcreateserial',
    '-days',
    '7',
    '-sha256',
    '-extfile',
    id + '.ext',
    '-out',
    id + '.crt',
  ]);
  chmodSync(join(directory, id + '.key'), 0o600);
}

export function createSecurityCertificates(
  directory: string,
  namespace = process.env.TEMPORAL_NAMESPACE ?? 'default',
) {
  directory = resolve(directory);
  const policyFile = join(directory, 'policy.json');
  const viewerWorkflowTaskQueues = Object.fromEntries(
    workflowStartCatalog().map(({ workflowType, queues }) => [
      workflowType,
      queues.map(({ taskQueue }) => taskQueue),
    ]),
  );
  if (existsSync(policyFile)) {
    const policy = JSON.parse(readFileSync(policyFile, 'utf8'));
    if (policy.namespace !== namespace)
      throw new Error('Use a new demo directory when changing the Temporal namespace');
    const migrateReader = Object.hasOwn(policy, 'readerCertificateFingerprints');
    if (migrateReader && Object.hasOwn(policy, 'viewerCertificateFingerprints'))
      throw new Error('Policy contains both obsolete reader and viewer bindings');
    const required = migrateReader
      ? identities.map((id) => (id === 'viewer' ? 'reader' : id))
      : identities;
    for (const id of ['ca', ...required, 'rogue-client']) {
      const certificate = new X509Certificate(readFileSync(join(directory, id + '.crt')));
      if (Date.parse(certificate.validTo) <= Date.now())
        throw new Error('Local security certificate expired; generate a new demo directory');
      if (!existsSync(join(directory, id + '.key')))
        throw new Error('Local demo private key is missing');
    }
    const fingerprints = [
      ['worker', policy.workerCertificateFingerprints],
      migrateReader
        ? ['reader', policy.readerCertificateFingerprints]
        : ['viewer', policy.viewerCertificateFingerprints],
      ['system', policy.systemCertificateFingerprints],
      ...['client-a', 'client-b'].map((id) => [
        id,
        policy.clients?.find((entry: { id: string }) => entry.id === id)?.certificateFingerprints,
      ]),
    ] as [string, unknown][];
    for (const [id, pins] of fingerprints) {
      if (!Array.isArray(pins) || !pins.includes(certificateFingerprint(directory, id)))
        throw new Error('Certificate and policy disagree for ' + id);
    }
    if (migrateReader) {
      // Explicitly running security setup retires the old reader pin. Issue a
      // different credential, so existing reader certificates gain no new rights.
      if (existsSync(join(directory, 'viewer.crt')) || existsSync(join(directory, 'viewer.key')))
        throw new Error(
          'Viewer credential already exists during reader migration; use a new demo directory or resolve the incomplete migration',
        );
      issueIdentity(directory, 'viewer');
      delete policy.readerCertificateFingerprints;
      policy.viewerCertificateFingerprints = [certificateFingerprint(directory, 'viewer')];
    }
    if (migrateReader || !Object.hasOwn(policy, 'viewerWorkflowTaskQueues')) {
      policy.viewerWorkflowTaskQueues ??= viewerWorkflowTaskQueues;
      writeFileSync(policyFile + '.tmp', JSON.stringify(policy, null, 2) + '\n', { mode: 0o600 });
      renameSync(policyFile + '.tmp', policyFile);
    }
    return { directory, policyFile };
  }
  if (existsSync(directory))
    throw new Error(
      'Security certificate directory already exists without a complete policy; choose a new directory',
    );
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  openssl(directory, [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-nodes',
    '-days',
    '7',
    '-subj',
    '/CN=Mailbox Local Demo CA',
    '-keyout',
    'ca.key',
    '-out',
    'ca.crt',
    '-addext',
    'basicConstraints=critical,CA:TRUE',
    '-addext',
    'keyUsage=critical,keyCertSign,cRLSign',
  ]);
  for (const id of identities) issueIdentity(directory, id);
  // Deliberately untrusted, self-signed client for the negative handshake case.
  openssl(directory, [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-sha256',
    '-nodes',
    '-days',
    '7',
    '-subj',
    '/CN=untrusted-client',
    '-keyout',
    'rogue-client.key',
    '-out',
    'rogue-client.crt',
    '-addext',
    'extendedKeyUsage=clientAuth',
  ]);
  for (const id of ['ca', ...identities, 'rogue-client'])
    chmodSync(join(directory, id + '.key'), 0o600);
  const clients = ['client-a', 'client-b'].map((id, index) => ({
    id,
    certificateFingerprints: [certificateFingerprint(directory, id)],
    workflowTypes: [index === 0 ? WorkflowTypes.PERSONAL : WorkflowTypes.ROOM],
    workflowIdPrefix: 'mailbox-' + id + '-',
  }));
  const policy = {
    namespace,
    workflowTaskQueues: Object.fromEntries(
      clients.flatMap((client) => client.workflowTypes).map((type) => [type, workflowQueue(type)]),
    ),
    clients,
    workerCertificateFingerprints: [certificateFingerprint(directory, 'worker')],
    viewerCertificateFingerprints: [certificateFingerprint(directory, 'viewer')],
    viewerWorkflowTaskQueues,
    systemCertificateFingerprints: [certificateFingerprint(directory, 'system')],
  };
  writeFileSync(policyFile, JSON.stringify(policy, null, 2) + '\n');
  return { directory, policyFile };
}
