import type { Task } from '@unrld-aura/agent-core';
import type { PageCommand } from '@unrld-aura/browser-tools';

export type PageMessage = { type: 'aura:snapshot' } | { type: 'aura:run'; command: PageCommand };

export type PanelMessage =
  | { type: 'start'; instruction: string; followUp: boolean }
  | { type: 'pause' | 'resume' | 'stop' | 'retry'; id: string }
  | { type: 'approve'; id: string; ok: boolean }
  | { type: 'answer'; id: string; text: string };

export interface StateMessage {
  type: 'state';
  tasks: Task[];
}
