import type { PanelMessage, StateMessage } from '../services/messages';
import { createRunner } from '../services/runner';
import { listTasks } from '../services/store';

export default defineBackground(() => {
  void browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  // Keep the API key out of reach of content scripts.
  void browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

  type Port = Parameters<Parameters<typeof browser.runtime.onConnect.addListener>[0]>[0];
  const panels = new Set<Port>();

  const publish = async (only?: Port) => {
    const state: StateMessage = { type: 'state', tasks: (await listTasks()).slice(-30) };
    for (const port of only ? [only] : panels) port.postMessage(state);
  };

  const runner = createRunner(() => publish());

  browser.runtime.onConnect.addListener((port) => {
    // Only our own extension pages may drive the agent.
    if (port.name !== 'panel' || !port.sender?.url?.startsWith(browser.runtime.getURL('/'))) return;
    panels.add(port);
    port.onDisconnect.addListener(() => panels.delete(port));
    port.onMessage.addListener((message) => void runner.handle(message as PanelMessage));
    void runner.ready.then(() => publish(port));
  });
});
