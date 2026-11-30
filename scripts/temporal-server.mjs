import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const temporalServerEntry =
  'build/temporal-server/temporal-mtls' + (process.platform === 'win32' ? '.exe' : '');

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const output = resolve(temporalServerEntry);
  mkdirSync(dirname(output), { recursive: true });
  const go = process.env.TEMPORAL_GO_EXECUTABLE || 'go';
  const version = spawnSync(go, ['version'], {
    encoding: 'utf8',
    cwd: 'src/platform/temporal-server',
  });
  if (version.error || version.status !== 0 || !version.stdout.startsWith('go version go')) {
    console.error('Install Go 1.26.10 or later, or set TEMPORAL_GO_EXECUTABLE to its path.');
    if (version.stderr?.trim()) console.error(version.stderr.trim());
    process.exit(1);
  }
  console.log(version.stdout.trim());
  const args = process.argv.includes('--test')
    ? ['test', '-buildvcs=false', '-mod=readonly', '.']
    : ['build', '-buildvcs=false', '-mod=readonly', '-ldflags=-s -w', '-o', output, '.'];
  const result = spawnSync(go, args, {
    cwd: 'src/platform/temporal-server',
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}
