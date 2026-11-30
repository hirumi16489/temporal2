import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const [role, ...args] = process.argv.slice(2);
const targets = {
  worker: 'build/backend/src/platform/worker-runtime/main.js',
  viewer: 'viewer/server.mjs',
};
if (!Object.hasOwn(targets, role) || (role === 'worker' && !args[0])) {
  console.error('Usage: npm run app:start -- worker <deployment> | viewer');
  process.exit(1);
}
if (!existsSync(targets[role])) {
  console.error('Run npm run build:production before starting ' + role);
  process.exit(1);
}
const result = spawnSync(process.execPath, [targets[role], ...args], { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
