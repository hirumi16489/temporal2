import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoPacing, pacedAttempt } from '../../demo/src/runtime/pacing';

test('demo presentation defaults are slow and fast mode is explicit', () => {
  assert.deepEqual(demoPacing({}), { minimumActivityMs: 15_000, maximumActivityMs: 30_000 });
  assert.deepEqual(demoPacing({ DEMO_PACING_PROFILE: 'fast' }), {
    minimumActivityMs: 0,
    maximumActivityMs: 0,
  });
  for (const env of [
    { DEMO_PACING_PROFILE: 'unknown' },
    { DEMO_ACTIVITY_MIN_MS: '-1' },
    { DEMO_ACTIVITY_MIN_MS: '20000', DEMO_ACTIVITY_MAX_MS: '15000' },
    { DEMO_ACTIVITY_MAX_MS: '30001' },
    { DEMO_ACTIVITY_MIN_MS: 'NaN' },
    { DEMO_ACTIVITY_MIN_MS: '1.5' },
  ])
    assert.throws(() => demoPacing(env));
});

test('pacing subtracts provider duration and applies to successful and failed attempts', async () => {
  const waits: number[] = [];
  let now = 0;
  const timing = { now: () => now, random: () => 20_000 };
  const wait = async (ms: number) => {
    waits.push(ms);
  };
  const pacing = demoPacing({});
  assert.equal(
    await pacedAttempt(
      async () => {
        now += 1_000;
        return 'ok';
      },
      pacing,
      wait,
      timing,
    ),
    'ok',
  );
  assert.deepEqual(waits, [19_000]);
  const permissionError = new Error('Permission denied');
  await assert.rejects(
    pacedAttempt(
      async () => {
        now += 2_000;
        throw permissionError;
      },
      pacing,
      wait,
      timing,
    ),
    (error) => error === permissionError,
  );
  assert.deepEqual(waits, [19_000, 18_000]);
  await pacedAttempt(
    async () => {
      now += 35_000;
    },
    pacing,
    wait,
    timing,
  );
  assert.equal(waits.length, 2, 'slow provider calls receive no extra delay');
});

test('pacing awaits an asynchronous timer without blocking and propagates cancellation', async () => {
  let release!: () => void;
  let finished = false;
  const cancelled = new Error('Cancelled');
  const pending = pacedAttempt(
    async () => 'ok',
    demoPacing({}),
    () =>
      new Promise<void>((resolve) => {
        release = resolve;
      }),
    { now: () => 0, random: () => 15_000 },
  );
  void pending.then(() => {
    finished = true;
  });
  await Promise.resolve();
  assert.equal(finished, false);
  release();
  assert.equal(await pending, 'ok');
  await assert.rejects(
    pacedAttempt(
      async () => 'ok',
      demoPacing({}),
      async () => {
        throw cancelled;
      },
      { now: () => 0, random: () => 15_000 },
    ),
    (error) => error === cancelled,
  );
});
