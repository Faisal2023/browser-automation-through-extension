import type { Action, BrowserAction } from './actions';

export interface PageElement {
  ref: string;
  role: string;
  name: string;
  value?: string;
  inputType?: string;
  disabled?: boolean;
  /** Password, payment-card and one-time-code fields. Never read and never written. */
  sensitive?: boolean;
  /** Method of the enclosing form, if any. */
  formMethod?: 'get' | 'post' | 'dialog';
  /** True if activating the element submits its form. */
  submits?: boolean;
  href?: string;
}

export interface Observation {
  /** Identifies the document the refs belong to. */
  documentId: string;
  url: string;
  title: string;
  text: string;
  elements: PageElement[];
  tabs: { id: number; title: string; url: string; current: boolean }[];
  note?: string;
}

export interface ActionResult {
  ok: boolean;
  detail: string;
}

export interface BrowserDriver {
  observe(): Promise<Observation>;
  perform(action: BrowserAction, before: Observation): Promise<ActionResult>;
}

export interface DecisionContext {
  task: Task;
  observation: Observation;
}

export interface Model {
  decide(context: DecisionContext, signal: AbortSignal): Promise<Action>;
}

export type TaskStatus =
  | 'queued'
  | 'running'
  | 'paused'
  | 'awaiting_approval'
  | 'awaiting_user'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface Step {
  at: number;
  action: Action;
  result: ActionResult;
}

export interface Task {
  id: string;
  instruction: string;
  /** Summary of the previous task, so follow-up instructions make sense. */
  context?: string;
  status: TaskStatus;
  plan: string[];
  steps: Step[];
  records: Record<string, string>[];
  pending?: { kind: 'approval' | 'question'; message: string };
  report?: string;
  /** What the agent is waiting on right now. */
  activity?: string;
  /** Latest provider or page error, shown while it retries. */
  warning?: string;
  createdAt: number;
  updatedAt: number;
}
