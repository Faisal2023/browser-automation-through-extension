import type { Action, BrowserAction } from './actions';
import { assess } from './policies';
import { setStatus } from './state-machine';
import type { ActionResult, BrowserDriver, Model, Observation, Task } from './types';

export interface RunOptions {
  model: Model;
  browser: BrowserDriver;
  signal: AbortSignal;
  strict?: boolean;
  maxSteps?: number;
  shouldPause(): boolean;
  approve(message: string): Promise<boolean>;
  ask(question: string): Promise<string>;
  onUpdate(task: Task): Promise<void> | void;
  timeouts?: { page?: number; model?: number };
}

const MAX_CONSECUTIVE_FAILURES = 4;
const MAX_REPEATS = 3;

const fingerprint = (p: Observation) =>
  JSON.stringify([p.url, p.title, p.text, p.elements.map((e) => [e.role, e.name, e.value])]);

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Rejects on timeout or cancel, even if the underlying call never settles. */
async function bounded<T>(what: string, ms: number, signal: AbortSignal, run: (s: AbortSignal) => Promise<T>) {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(ms)]);
  let onAbort = () => {};
  const stopped = new Promise<never>((_, reject) => {
    onAbort = () =>
      reject(signal.aborted ? signal.reason : new Error(`${what} did not answer within ${ms / 1000} s`));
    if (limit.aborted) onAbort();
    else limit.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([run(limit), stopped]);
  } finally {
    limit.removeEventListener('abort', onAbort);
  }
}

/**
 * observe -> decide -> check policy -> act -> verify, until the task finishes, fails,
 * is paused or is cancelled. Mutates and returns the task.
 */
export async function runTask(task: Task, options: RunOptions): Promise<Task> {
  const { model, browser, signal, maxSteps = 40 } = options;
  const pageMs = options.timeouts?.page ?? 30_000;
  const modelMs = options.timeouts?.model ?? 60_000;
  let failures = 0;
  const seen = new Map<string, number>();

  const save = async () => {
    task.updatedAt = Date.now();
    await options.onUpdate(task);
  };
  const end = async (status: 'completed' | 'failed' | 'cancelled' | 'paused', report?: string) => {
    task.pending = undefined;
    task.activity = undefined;
    task.warning = undefined;
    if (report !== undefined) task.report = report;
    setStatus(task, status);
    await save();
    return task;
  };
  const waitFor = async <T>(kind: 'approval' | 'question', text: string, wait: Promise<T>) => {
    task.pending = { kind, message: text };
    setStatus(task, kind === 'approval' ? 'awaiting_approval' : 'awaiting_user');
    await save();
    const answer = await wait;
    signal.throwIfAborted();
    task.pending = undefined;
    setStatus(task, 'running');
    await save();
    return answer;
  };
  const doing = async (activity: string) => {
    task.activity = activity;
    await save();
  };
  const observe = () => bounded('The page', pageMs, signal, () => browser.observe());
  const log = async (action: Action, result: ActionResult) => {
    task.activity = undefined;
    task.steps.push({ at: Date.now(), action, result });
    failures = result.ok ? 0 : failures + 1;
    await save();
  };

  setStatus(task, 'running');
  task.report = undefined;
  task.warning = undefined;
  await save();

  try {
    // The budget is per run, so a retry or resume gets a fresh one.
    for (let turn = 0; turn < maxSteps; turn++) {
      signal.throwIfAborted();
      if (options.shouldPause()) return await end('paused');

      await doing('Reading the page');
      const before = await observe();
      let action: Action;
      try {
        await doing('Waiting for Gemini');
        action = await bounded('Gemini', modelMs, signal, (s) => model.decide({ task, observation: before }, s));
        task.warning = undefined;
      } catch (error) {
        signal.throwIfAborted();
        if (++failures >= 2) return await end('failed', `The AI provider failed: ${message(error)}`);
        task.warning = `${message(error)} (retrying)`;
        continue;
      }
      signal.throwIfAborted();

      if (action.name === 'finish') {
        await log(action, { ok: true, detail: 'Finished' });
        return await end(action.input.success ? 'completed' : 'failed', action.input.summary);
      }
      if (action.name === 'set_plan') {
        task.plan = action.input.steps;
        await log(action, { ok: true, detail: 'Plan updated' });
        continue;
      }
      if (action.name === 'record') {
        const known = new Set(task.records.map((r) => JSON.stringify(r)));
        const fresh = action.input.rows.filter((r) => !known.has(JSON.stringify(r)));
        task.records.push(...fresh);
        await log(action, { ok: true, detail: `Saved ${fresh.length} new rows` });
        continue;
      }
      if (action.name === 'ask_user') {
        const answer = await waitFor('question', action.input.question, options.ask(action.input.question));
        await log(action, { ok: true, detail: `User answered: ${answer}` });
        continue;
      }

      const key = `${action.name}|${JSON.stringify(action.input)}|${fingerprint(before)}`;
      const repeats = (seen.get(key) ?? 0) + 1;
      seen.set(key, repeats);
      // Scrolling and waiting can legitimately repeat on a page that has not changed yet.
      if (repeats > MAX_REPEATS && action.name !== 'wait' && action.name !== 'scroll') {
        return await end('failed', `Stopped: "${action.name}" kept repeating without progress.`);
      }

      const verdict = assess(action, before, { strict: options.strict ?? false });
      if (verdict.kind === 'deny') {
        await log(action, { ok: false, detail: `Blocked: ${verdict.reason}` });
      } else if (
        verdict.kind === 'confirm' &&
        !(await waitFor('approval', verdict.reason, options.approve(verdict.reason)))
      ) {
        await log(action, { ok: false, detail: 'The user declined this action. Do not retry it.' });
      } else {
        let result: ActionResult;
        try {
          await doing(`Doing: ${action.name}`);
          const chosen = action;
          result = await bounded('The page', pageMs, signal, () => browser.perform(chosen as BrowserAction, before));
          if (result.ok && action.name === 'click') {
            const after = await observe();
            if (fingerprint(after) === fingerprint(before)) {
              result = { ok: true, detail: `${result.detail}. No visible change on the page.` };
            }
          }
        } catch (error) {
          result = { ok: false, detail: message(error) };
        }
        await log(action, result);
      }

      if (failures >= MAX_CONSECUTIVE_FAILURES) {
        return await end('failed', `Stopped after ${failures} failed actions in a row.`);
      }
    }
    return await end('failed', `Stopped at the limit of ${maxSteps} steps.`);
  } catch (error) {
    if (signal.aborted) return await end(signal.reason === 'pause' ? 'paused' : 'cancelled');
    return await end('failed', message(error));
  }
}
