import { z } from 'zod';

const ref = z.string().describe('Element ref from the current page snapshot, e.g. "e12"');
const url = z.string().describe('Absolute http(s) URL');
const tabId = z.number().int().describe('Tab id from the open tabs list');

/** One schema per tool. The same schemas are offered to the model and validate its replies. */
export const actionSchemas = {
  set_plan: {
    description: 'Record or revise the step-by-step plan.',
    schema: z.object({ steps: z.array(z.string()).min(1).max(12) }),
  },
  navigate: { description: 'Open a URL in the current tab.', schema: z.object({ url }) },
  open_tab: { description: 'Open a URL in a new tab and work there.', schema: z.object({ url }) },
  switch_tab: { description: 'Work in another open tab.', schema: z.object({ tabId }) },
  close_tab: { description: 'Close a tab.', schema: z.object({ tabId }) },
  go_back: { description: 'Browser back.', schema: z.object({}) },
  go_forward: { description: 'Browser forward.', schema: z.object({}) },
  click: { description: 'Click an element.', schema: z.object({ ref }) },
  type: {
    description: 'Replace the content of a text field. Set submit to press Enter afterwards.',
    schema: z.object({ ref, text: z.string(), submit: z.boolean().optional() }),
  },
  select: {
    description: 'Choose a dropdown option by value or visible label.',
    schema: z.object({ ref, value: z.string() }),
  },
  scroll: { description: 'Scroll the page.', schema: z.object({ direction: z.enum(['up', 'down']) }) },
  wait: {
    description: 'Wait for the page to update.',
    schema: z.object({ ms: z.number().int().min(100).max(10_000) }),
  },
  record: {
    description:
      'Save structured rows you have actually seen on a page. Use the same keys for every row.',
    schema: z.object({ rows: z.array(z.record(z.string(), z.string())).min(1).max(100) }),
  },
  ask_user: {
    description: 'Ask the user for information or a decision you cannot make yourself.',
    schema: z.object({ question: z.string() }),
  },
  finish: {
    description:
      'End the task. success=false if the goal was not fully met; say what is missing in summary.',
    schema: z.object({ success: z.boolean(), summary: z.string() }),
  },
} as const;

export type ActionName = keyof typeof actionSchemas;

export type Action = {
  [K in ActionName]: { name: K; input: z.infer<(typeof actionSchemas)[K]['schema']> };
}[ActionName];

export function parseAction(name: string, input: unknown): Action {
  if (!Object.hasOwn(actionSchemas, name)) throw new Error(`Unknown action "${name}"`);
  const parsed = actionSchemas[name as ActionName].schema.parse(input);
  return { name, input: parsed } as Action;
}

export type BrowserAction = Extract<
  Action,
  {
    name:
      | 'navigate' | 'open_tab' | 'switch_tab' | 'close_tab' | 'go_back' | 'go_forward'
      | 'click' | 'type' | 'select' | 'scroll' | 'wait';
  }
>;
