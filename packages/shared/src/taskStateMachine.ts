export const TASK_STATES = [
  'QUEUED',
  'PLANNED',
  'RUNNING',
  'RESEARCHING',
  'GENERATING',
  'RENDERING',
  'QUALITY_CHECK',
  'WAITING_FOR_APPROVAL',
  'READY_TO_UPLOAD',
  'UPLOADING',
  'SCHEDULED',
  'PUBLISHED',
  'ANALYZED',
  'BLOCKED',
  'FAILED',
  'CANCELLED',
  'RETRY_PENDING'
] as const;

export type TaskState = (typeof TASK_STATES)[number];

export const TERMINAL_TASK_STATES: ReadonlySet<TaskState> = new Set([
  'ANALYZED',
  'CANCELLED'
]);

const ALLOWED_TRANSITIONS: Record<TaskState, ReadonlyArray<TaskState>> = {
  QUEUED: ['PLANNED', 'RUNNING', 'BLOCKED', 'FAILED', 'CANCELLED'],
  PLANNED: ['RUNNING', 'RESEARCHING', 'BLOCKED', 'FAILED', 'CANCELLED'],
  RUNNING: [
    'RESEARCHING',
    'GENERATING',
    'RENDERING',
    'QUALITY_CHECK',
    'WAITING_FOR_APPROVAL',
    'READY_TO_UPLOAD',
    'PUBLISHED',
    'ANALYZED',
    'BLOCKED',
    'FAILED',
    'CANCELLED'
  ],
  RESEARCHING: ['PLANNED', 'GENERATING', 'BLOCKED', 'FAILED', 'CANCELLED'],
  GENERATING: ['RENDERING', 'QUALITY_CHECK', 'BLOCKED', 'FAILED', 'CANCELLED'],
  RENDERING: ['QUALITY_CHECK', 'BLOCKED', 'FAILED', 'CANCELLED'],
  QUALITY_CHECK: ['WAITING_FOR_APPROVAL', 'READY_TO_UPLOAD', 'BLOCKED', 'FAILED', 'CANCELLED'],
  WAITING_FOR_APPROVAL: ['READY_TO_UPLOAD', 'BLOCKED', 'CANCELLED'],
  READY_TO_UPLOAD: ['UPLOADING', 'BLOCKED', 'FAILED', 'CANCELLED'],
  UPLOADING: ['SCHEDULED', 'PUBLISHED', 'BLOCKED', 'FAILED', 'RETRY_PENDING', 'CANCELLED'],
  SCHEDULED: ['PUBLISHED', 'BLOCKED', 'FAILED', 'CANCELLED'],
  PUBLISHED: ['ANALYZED'],
  ANALYZED: [],
  BLOCKED: ['RETRY_PENDING', 'QUEUED', 'CANCELLED'],
  FAILED: ['RETRY_PENDING', 'CANCELLED'],
  CANCELLED: [],
  RETRY_PENDING: ['QUEUED', 'RUNNING', 'BLOCKED', 'FAILED', 'CANCELLED']
};

export function canTransitionTaskState(from: TaskState, to: TaskState): boolean {
  if (from === to) {
    return true;
  }
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertValidTaskTransition(from: TaskState, to: TaskState): void {
  if (!canTransitionTaskState(from, to)) {
    throw new Error(`Invalid task state transition: ${from} -> ${to}`);
  }
}

export function isTerminalTaskState(state: TaskState): boolean {
  return TERMINAL_TASK_STATES.has(state);
}
