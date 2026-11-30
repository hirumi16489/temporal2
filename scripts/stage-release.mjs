import { existsSync, mkdirSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { compiledDependencies, bundleFingerprint } from './compiled-dependencies.mjs';
import { temporalServerEntry } from './temporal-server.mjs';

const [role, suppliedDestination] = process.argv.slice(2);
const root = resolve('.');
if (!suppliedDestination)
  throw new Error(
    'Usage: npm run release:stage -- <worker-name|viewer|temporal-server> <new-directory>',
  );
const destination = resolve(suppliedDestination);
if (destination === root || destination.startsWith(root + sep))
  throw new Error('Stage outside the source tree, into a new directory');
if (existsSync(destination))
  throw new Error('Destination must not exist; staging never overwrites an existing release');

const require = createRequire(import.meta.url);
const nativeServer = role === 'temporal-server';
const worker = role !== 'viewer' && !nativeServer;
const backend = 'build/backend';
let entry;
let args = [];
let queue;
let paths;
if (role === 'viewer') {
  entry = 'viewer/server.mjs';
  paths = [
    'build/viewer',
    'viewer/server.mjs',
    'viewer/server-lib.mjs',
    'viewer/history.mjs',
    'config/security/viewer.env.example',
    'config/security/viewer-ui.env.example',
    'viewer/UPSTREAM.md',
    'viewer/UPSTREAM-LICENSE',
    ...compiledDependencies([backend + '/src/routing/index.js']),
  ];
} else if (nativeServer) {
  entry = temporalServerEntry;
  args = ['--config', '/run/config/temporal.yaml', '--policy', '/run/config/policy.json'];
  paths = [entry, 'config/security/policy.example.json'];
} else {
  const { workerDefinition } = require('../build/backend/workers/catalog.js');
  const definition = workerDefinition(role);
  entry = backend + '/src/platform/worker-runtime/main.js';
  args = [role];
  queue = definition.taskQueue;
  const activityModules = Object.values(definition.activities).map(
    (module) => backend + '/src/' + module + '.js',
  );
  paths = compiledDependencies([entry, ...activityModules]);
  if (Object.keys(definition.workflows).length) {
    const dir = `${backend}/workers/${role}`;
    const stamp = dir + '/workflow-bundle.inputs';
    if (!existsSync(stamp) || readFileSync(stamp, 'utf8').trim() !== bundleFingerprint(role))
      throw new Error('Rebuild this worker before staging: ' + role);
    paths.push(dir + '/workflow-bundle.js');
  }
  paths.push(`workers/${role}/deployment.yaml`);
}

for (const path of paths)
  if (!existsSync(path)) throw new Error('Build the selected release first. Missing ' + path);
mkdirSync(destination, { recursive: true });
for (const path of new Set(paths)) {
  const target = resolve(destination, path);
  mkdirSync(dirname(target), { recursive: true });
  cpSync(path, target, { recursive: true });
}
const command = nativeServer ? ['./' + entry, ...args] : ['node', entry, ...args];
const install = worker ? 'npm ci --omit=dev' : null;

function write(path, content) {
  writeFileSync(resolve(destination, path), content);
}
function json(path, content) {
  write(path, JSON.stringify(content, null, 2) + '\n');
}

if (install) {
  const { name, version, type, engines, dependencies } = JSON.parse(
    readFileSync('package.json', 'utf8'),
  );
  json('package.json', {
    name,
    version,
    private: true,
    type,
    engines,
    dependencies,
    scripts: { start: command.join(' ') },
  });
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  lock.packages[''] = { name, version, engines, dependencies };
  for (const [path, item] of Object.entries(lock.packages)) {
    if (path === 'viewer' || path.startsWith('viewer/') || item.link) delete lock.packages[path];
  }
  json('package-lock.json', lock);
}

const dockerfile = nativeServer
  ? [
      'FROM debian:bookworm-slim',
      'WORKDIR /app',
      'COPY --chown=1000:1000 . .',
      'USER 1000:1000',
      'ENTRYPOINT ' + JSON.stringify(['./' + entry]),
      'CMD ' + JSON.stringify(args),
    ]
  : [
      'FROM node:24-bookworm-slim',
      'WORKDIR /app',
      ...(install ? ['COPY package*.json ./', 'RUN npm ci --omit=dev --no-audit'] : []),
      'COPY --chown=node:node . .',
      'USER 1000:1000',
      'CMD ' + JSON.stringify(command),
    ];
write('Dockerfile', dockerfile.join('\n') + '\n');
write('.dockerignore', 'node_modules\n.env\n*.key\n');
json('release.json', { role, entry, args, install, ...(queue && { taskQueue: queue }) });

const deployment = worker
  ? `\nKubernetes example is in workers/${role}/deployment.yaml. Bind approved provider adapters before deploying a worker that registers activities.\n`
  : '';
const buildImage = nativeServer
  ? '\nBuild for the Linux target before using the Dockerfile. Mount your Temporal YAML, certificate files, and authorization policy at deployment.\n'
  : '\nBuild the image from this directory using the included Dockerfile.\n';
write(
  'RELEASE.md',
  '# ' +
    role +
    ' release\n\n' +
    (install
      ? 'Install runtime dependencies from this directory.\n\n```sh\n' + install + '\n```\n\n'
      : '') +
    'Start the application from the release directory.\n\n```sh\n' +
    command.join(' ') +
    '\n```\n' +
    buildImage +
    deployment,
);
console.log('Staged ' + role + ' at ' + relative(root, destination));
