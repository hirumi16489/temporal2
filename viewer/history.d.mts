import type { HistoryEvent, RunLineage, ResetPoint } from './src/types/schema';

export function eventName(event?: HistoryEvent): string;
export function eventAttributes(event?: HistoryEvent): any;
export function resetMarker(events: HistoryEvent[], runId?: string): HistoryEvent | undefined;
export function runLineage(events: HistoryEvent[], runId?: string): RunLineage;
export function resetPoints(events: HistoryEvent[]): ResetPoint[];
export function visibilityLiteral(value: string): string;
