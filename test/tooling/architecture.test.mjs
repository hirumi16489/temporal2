import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

test('architecture guard keeps domain and workflow definitions independent of runtime and mocks', () => {
  const directory = mkdtempSync(join(tmpdir(), 'architecture-'));
  function write(path, source) {
    const target = join(directory, path);
    mkdirSync(join(target, '..'), { recursive: true });
    writeFileSync(target, source);
  }
  function check() {
    return spawnSync(process.execPath, [resolve('scripts/check-boundaries.mjs')], {
      cwd: directory,
      encoding: 'utf8',
    });
  }
  try {
    write('src/mailbox/domain/item.ts', 'export const value = 1;');
    write('src/mailbox/application/contracts/input.ts', 'export type Input = string;');
    write(
      'src/mailbox/workflows/example.ts',
      'import type { Input } from "../application/contracts/input";',
    );
    assert.equal(check().status, 0);
    write('src/mailbox/workflows/example.ts', 'import "../activities/invoke";');
    write(
      'src/mailbox/domain/item.ts',
      'import { readFileSync } from "node:fs"; fetch("https://example.invalid");',
    );
    write('src/platform/worker-runtime/main.ts', 'import "../../../demo/src/runtime/worker";');
    const result = check();
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Workflow sandbox cannot depend on runtime code/);
    assert.match(result.stderr, /Node IO is forbidden/);
    assert.match(result.stderr, /External IO must go through/);
    assert.match(result.stderr, /Production code cannot import test or demo code/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
