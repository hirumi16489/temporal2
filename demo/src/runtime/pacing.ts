import { randomInt } from 'node:crypto';
import profiles from '../../config/pacing.json';

export interface DemoPacing {
  minimumActivityMs: number;
  maximumActivityMs: number;
}

export function demoPacing(env: NodeJS.ProcessEnv = process.env): DemoPacing {
  const profile = env.DEMO_PACING_PROFILE ?? 'presentation';
  if (profile !== 'presentation' && profile !== 'fast')
    throw new Error('DEMO_PACING_PROFILE must be presentation or fast');
  const defaults = profiles[profile];
  const minimumActivityMs = Number(env.DEMO_ACTIVITY_MIN_MS ?? defaults.minimumActivityMs);
  const maximumActivityMs = Number(env.DEMO_ACTIVITY_MAX_MS ?? defaults.maximumActivityMs);
  if (
    !Number.isInteger(minimumActivityMs) ||
    !Number.isInteger(maximumActivityMs) ||
    minimumActivityMs < 0 ||
    maximumActivityMs < minimumActivityMs ||
    maximumActivityMs > 30_000
  )
    throw new Error('Demo Activity durations must be integers: 0 <= MIN <= MAX <= 30000 ms');
  return { minimumActivityMs, maximumActivityMs };
}

// The delay applies to one Activity attempt (or one batch Activity), not to
// every provider call inside it. Services and production worker hosts stay unpaced.
export async function pacedAttempt<T>(
  execute: () => Promise<T>,
  pacing: DemoPacing,
  sleep: (milliseconds: number) => Promise<void>,
  timing = { now: () => performance.now(), random: randomInt },
): Promise<T> {
  const target = timing.random(pacing.minimumActivityMs, pacing.maximumActivityMs + 1);
  const startedAt = timing.now();
  try {
    return await execute();
  } finally {
    const remaining = Math.ceil(target - (timing.now() - startedAt));
    if (remaining > 0) await sleep(remaining);
  }
}
