import { createPageAgent } from '@unrld-aura/browser-tools';
import type { PageMessage } from '../services/messages';

// Injected only into the tab a task is working on.
export default defineContentScript({
  matches: ['<all_urls>'],
  registration: 'runtime',
  main() {
    const flag = window as Window & { __auraReady?: boolean };
    if (flag.__auraReady) return;
    flag.__auraReady = true;

    const agent = createPageAgent();
    browser.runtime.onMessage.addListener((message: PageMessage, _sender, respond) => {
      if (message.type === 'aura:snapshot') respond(agent.snapshot());
      else if (message.type === 'aura:run') respond(agent.run(message.command));
    });
  },
});
