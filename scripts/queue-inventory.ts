import { routesFor } from '../src/routing/index';

const [kind, type] = process.argv.slice(2);
if ((kind !== 'workflow' && kind !== 'activity') || !type)
  throw new Error('Usage: npm run inspect:queues -- <workflow|activity> <type>');
const rows = routesFor(kind, type);
if (!rows.length) throw new Error(`No workers register ${kind} ${type}`);
console.table(rows);
