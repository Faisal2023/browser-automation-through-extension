import type { Task, TaskStatus } from './types';

const transitions: Record<TaskStatus, readonly TaskStatus[]> = {
  queued: ['running', 'cancelled'],
  running: ['paused', 'awaiting_approval', 'awaiting_user', 'completed', 'failed', 'cancelled'],
  paused: ['queued', 'cancelled'],
  awaiting_approval: ['running', 'paused', 'cancelled', 'failed'],
  awaiting_user: ['running', 'paused', 'cancelled', 'failed'],
  completed: [],
  failed: ['queued'],
  cancelled: ['queued'],
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return transitions[from].includes(to);
}

export function setStatus(task: Task, to: TaskStatus): void {
  if (task.status === to) return;
  if (!canTransition(task.status, to)) throw new Error(`Invalid transition ${task.status} -> ${to}`);
  task.status = to;
  task.updatedAt = Date.now();
}

export function createTask(instruction: string, context?: string): Task {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    instruction,
    context,
    status: 'queued',
    plan: [],
    steps: [],
    records: [],
    createdAt: now,
    updatedAt: now,
  };
}
