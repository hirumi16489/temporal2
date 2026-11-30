import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

test('release staging includes the selected worker bundle, registration and deployment', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mailbox-releases-'));
  function stage(role) {
    const destination = join(directory, role);
    const result = spawnSync(process.execPath, ['scripts/stage-release.mjs', role, destination], {
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
    return {
      destination,
      metadata: JSON.parse(readFileSync(join(destination, 'release.json'), 'utf8')),
    };
  }
  try {
    for (const [role, other] of [
      ['latency-sensitive-requests', 'bulk'],
      ['bulk', 'latency-sensitive-requests'],
    ]) {
      const { destination, metadata } = stage(role);
      const has = (relative) => existsSync(join(destination, relative));
      assert.ok(has(metadata.entry));
      assert.deepEqual(metadata.args, [role]);
      assert.ok(has('Dockerfile'));
      assert.ok(has(`workers/${role}/deployment.yaml`));
      assert.ok(has(`build/backend/workers/${role}/workflow-bundle.js`));
      assert.equal(has(`build/backend/workers/${other}/workflow-bundle.js`), false);
      assert.equal(
        has('build/backend/src/mailbox/activities/distribution-group.js'),
        role === 'bulk',
      );
      assert.equal(has('build/backend/demo'), false);
      assert.equal(has('viewer'), false);
      const repeated = spawnSync(
        process.execPath,
        ['scripts/stage-release.mjs', role, destination],
        { encoding: 'utf8' },
      );
      assert.notEqual(repeated.status, 0);
      assert.match(repeated.stderr, /Destination must not exist/);
    }
    const { destination, metadata } = stage('viewer');
    assert.equal(metadata.install, null);
    assert.ok(existsSync(join(destination, 'build/viewer/index.html')));
    assert.ok(existsSync(join(destination, metadata.entry)));
    assert.ok(existsSync(join(destination, 'viewer/history.mjs')));
    assert.ok(existsSync(join(destination, 'build/backend/src/routing/index.js')));
    assert.ok(existsSync(join(destination, 'build/backend/workers/bulk/worker.json')));
    assert.ok(existsSync(join(destination, 'config/security/viewer.env.example')));
    assert.ok(existsSync(join(destination, 'config/security/viewer-ui.env.example')));
    assert.equal(existsSync(join(destination, 'node_modules')), false);
    const forbidden = spawnSync(
      process.execPath,
      ['scripts/stage-release.mjs', 'viewer', resolve('viewer')],
      { encoding: 'utf8' },
    );
    assert.notEqual(forbidden.status, 0);
    assert.match(forbidden.stderr, /Stage outside the source tree/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
