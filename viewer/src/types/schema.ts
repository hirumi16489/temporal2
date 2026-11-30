export interface WorkflowExecutionInfo {
  execution: { workflowId: string; runId: string };
  type: { name: string };
  startTime: string;
  closeTime?: string;
  status: string | number;
  historyLength: string;
  taskQueue?: string;
  parentExecution?: { workflowId: string; runId: string };
  executionTime: string;
  searchAttributes?: { indexedFields?: Record<string, unknown> };
  memo?: { fields?: Record<string, unknown> };
}

export interface ListWorkflowExecutionsResponse {
  executions: WorkflowExecutionInfo[];
  nextPageToken?: string;
}

export interface HistoryEvent {
  eventId: string;
  eventTime: string;
  eventType: string;
  version: string;
  taskId: string;
  [key: string]: any;
}

export interface PendingActivity {
  activityId: string;
  state?: string | number;
  activityType?: { name: string };
  attempt?: number;
  maximumAttempts?: number;
  paused?: boolean;
  scheduledTime?: string;
  lastStartedTime?: string;
  lastHeartbeatTime?: string;
  nextAttemptScheduleTime?: string;
  lastWorkerIdentity?: string;
  lastFailure?: unknown;
  heartbeatDetails?: unknown;
}

export interface WorkflowStartDraft {
  namespace: string;
  workflowId: string;
  workflows: {
    workflowType: string;
    queues: { worker: string; taskQueue: string; default: boolean }[];
  }[];
}

export interface WorkflowStartRequest {
  workflowType: string;
  workflowId: string;
  taskQueue: string;
  input?: unknown;
}

export interface WorkflowSnapshot {
  events: HistoryEvent[];
  description: {
    workflowExecutionInfo?: WorkflowExecutionInfo;
    executionInfo?: WorkflowExecutionInfo;
    pendingActivities?: PendingActivity[];
    [key: string]: any;
  };
}

export interface RunLineage {
  firstRunId?: string;
  relation?: {
    kind: 'reset' | 'retry' | 'continue-as-new' | 'cron' | 'continued';
    sourceRunId?: string;
    resetEventId?: string;
    reason?: string;
  };
}

export interface WorkflowRun extends RunLineage {
  info: WorkflowExecutionInfo;
  historyAvailable: boolean;
}

export interface RunList {
  runs: WorkflowRun[];
  latestRunId?: string;
  nextPageToken?: string;
}

export interface ResetPoint {
  eventId: string;
  eventTime: string;
  type: string;
  activities: string[];
  recommended: boolean;
}

export type ExecutionAction =
  'reset' | 'cancel' | 'terminate' | 'pause-activity' | 'unpause-activity' | 'reset-activity';

export interface ActionRequest {
  action: ExecutionAction;
  namespace: string;
  workflowId: string;
  runId: string;
  reason?: string;
  eventId?: string;
  activityId?: string;
}
