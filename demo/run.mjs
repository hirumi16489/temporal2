import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { simulatedWorkerEntry, simulatorEntry } from './entrypoints.mjs';

const [command = 'personal', ...args] = process.argv.slice(2);
if (command === '--help' || command === 'help') {
  console.log(`Usage: npm run demo -- <scenario> [args]

Scenarios: personal, room, group, child-workflows, shared-activities, propagation,
           retry, failure, idempotency, isolation, priority,
           batch [count], batched-personal, file <request.json>, recovery,
           security [matrix | <client> <kind>]

Scenario controls:
  repair <workflow-id>                  Restore the simulated dependency
  security setup                       Generate local test PKI
  request start <file> [worker]         Submit on the default or an eligible worker
  status <workflow-id>                  Query the workflow status

Manual launches:
  start-simulator
  start-worker <latency-sensitive-requests|bulk>`);
  process.exit(0);
}

const programs = {
  repair: ['build/backend/demo/src/scenarios/repair.js'],
  request: ['build/backend/demo/src/client/main.js'],
  status: ['build/backend/demo/src/client/main.js', 'status'],
  'start-simulator': [simulatorEntry],
  'start-worker': [simulatedWorkerEntry],
};
let program;
if (command === 'security') {
  program =
    args[0] === 'setup'
      ? ['build/backend/demo/src/security/setup.js', ...args.slice(1)]
      : ['build/backend/demo/src/security/main.js', ...args];
} else if (Object.hasOwn(programs, command)) {
  program = [...programs[command], ...args];
} else {
  program = ['build/backend/demo/src/scenarios/main.js', command, ...args];
}

if (!existsSync(program[0])) {
  console.error('Run npm run build or npm run dev first. Missing ' + program[0]);
  process.exit(1);
}
const result = spawnSync(process.execPath, program, { stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
