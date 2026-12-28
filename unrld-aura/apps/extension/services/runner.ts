import { canTransition, createTask, runTask, setStatus, type Task } from '@unrld-aura/agent-core';
import { createDriver } from './driver';
import { geminiModel } from './gemini';
import type { PanelMessage } from './messages';
import { loadSettings } from './settings';
import { getTask, listTasks, saveTask } from './store';

interface Active {
  id: string;
  abort: AbortController;
  pause: boolean;
  approve?: (ok: boolean) => void;
  answer?: (text: string) => void;
}

/** Runs queued tasks one at a time and persists every state change. */
export function createRunner(publish: () => Promise<void>) {
  let active: Active | undefined;
  let again = false; // a pump request arrived while one was busy

  const save = async (task: Task) => {
    await saveTask(task);
    await publish();
  };

  // A task that was mid-run when the service worker stopped needs an explicit resume.
  const recovered = listTasks().then(async (tasks) => {
    for (const task of tasks) {
      if (['running', 'awaiting_approval', 'awaiting_user'].includes(task.status)) {
        setStatus(task, 'paused');
        task.pending = undefined;
        await saveTask(task);
      }
    }
  });

  async function pump() {
    await recovered;
    if (active) {
      again = true;
      return;
    }
    again = false;
    const current: Active = { id: '', abort: new AbortController(), pause: false };
    active = current; // claim the slot before the first await
    let task: Task | undefined;
    let driver: ReturnType<typeof createDriver> | undefined;
    // Extension API calls keep the MV3 service worker alive while we wait.
    const keepAlive = setInterval(() => void browser.runtime.getPlatformInfo(), 20_000);
    try {
      task = (await listTasks()).find((t) => t.status === 'queued');
      if (!task) return;
      current.id = task.id;
      const settings = await loadSettings();
      const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
      if (!settings.apiKey || !tab?.id) {
        setStatus(task, 'running');
        setStatus(task, 'failed');
        task.report = settings.apiKey ? 'No active tab to work in.' : 'Add your Gemini API key in Settings.';
        await save(task);
        return;
      }
      driver = createDriver(tab.id);
      const pending = <T>(set: (resolve: (value: T) => void) => void, onAbort: T) =>
        new Promise<T>((resolve) => {
          set(resolve);
          current.abort.signal.addEventListener('abort', () => resolve(onAbort), { once: true });
        });

      await runTask(task, {
        model: geminiModel(settings),
        browser: driver,
        strict: settings.strict,
        signal: current.abort.signal,
        shouldPause: () => current.pause,
        approve: () => pending<boolean>((r) => (current.approve = r), false),
        ask: () => pending<string>((r) => (current.answer = r), ''),
        onUpdate: save,
      });
    } finally {
      clearInterval(keepAlive);
      driver?.dispose();
      active = undefined;
      if (task || again) void pump();
    }
  }

  async function handle(message: PanelMessage) {
    await recovered;
    if (message.type === 'start') {
      const previous = message.followUp
        ? (await listTasks()).filter((t) => t.report).at(-1)
        : undefined;
      const context = previous && `Instruction: ${previous.instruction}\nResult: ${previous.report}`;
      await save(createTask(message.instruction, context));
      return pump();
    }

    const isActive = active?.id === message.id;
    switch (message.type) {
      case 'approve':
        if (isActive) active!.approve?.(message.ok);
        return;
      case 'answer':
        if (isActive) active!.answer?.(message.text);
        return;
      case 'pause':
        if (!isActive) return;
        active!.pause = true;
        active!.abort.abort('pause');
        return;
      case 'stop': {
        if (isActive) return active!.abort.abort('stop');
        const task = await getTask(message.id);
        if (task && canTransition(task.status, 'cancelled')) {
          setStatus(task, 'cancelled');
          await save(task);
        }
        return;
      }
      case 'resume':
      case 'retry': {
        const task = await getTask(message.id);
        if (task && canTransition(task.status, 'queued')) {
          setStatus(task, 'queued');
          await save(task);
          return pump();
        }
      }
    }
  }

  return { handle, ready: recovered };
}
