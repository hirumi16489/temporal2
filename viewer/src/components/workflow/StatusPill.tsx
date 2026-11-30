import { CheckCircle2, CircleAlert, Clock3, LoaderCircle, CircleMinus } from 'lucide-react';
import { statusLabel } from '../../lib/execution';

export function StatusPill({ status }: { status?: string | number }) {
  const value = statusLabel(status);
  const running = value === 'RUNNING';
  const good = value === 'COMPLETED';
  const bad = ['FAILED', 'TIMED_OUT', 'TERMINATED'].includes(value);
  const Icon = running
    ? LoaderCircle
    : good
      ? CheckCircle2
      : bad
        ? CircleAlert
        : value === 'CANCELED'
          ? CircleMinus
          : Clock3;
  return (
    <span
      className={`execution-status ${running ? 'execution-status-live' : good ? 'execution-status-good' : bad ? 'execution-status-bad' : 'execution-status-muted'}`}
    >
      <Icon size={13} aria-hidden="true" className={running ? 'execution-spinner' : ''} />
      {value.replaceAll('_', ' ')}
    </span>
  );
}
