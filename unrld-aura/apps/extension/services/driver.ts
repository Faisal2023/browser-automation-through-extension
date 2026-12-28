import type { ActionResult, BrowserAction, BrowserDriver, Observation } from '@unrld-aura/agent-core';
import type { PageCommand, PageSnapshot } from '@unrld-aura/browser-tools';
import type { PageMessage } from './messages';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function settle(tabId: number) {
  await sleep(500);
  for (let i = 0; i < 75; i++) {
    const tab = await browser.tabs.get(tabId);
    if (tab.status === 'complete') return;
    await sleep(200);
  }
}

async function send<T>(tabId: number, message: PageMessage): Promise<T> {
  await browser.scripting.executeScript({ target: { tabId },
    files: ['/content-scripts/content.js'],
    // Do not wait for the page to finish loading; some pages never do.
    injectImmediately: true,
  });
  return browser.tabs.sendMessage(tabId, message);
}

/** Works on one tab, independent of which tab the user is looking at. */
export function createDriver(startTabId: number): BrowserDriver & { dispose(): void } {
  let tabId = startTabId;
  let opened: number | undefined;

  // Follow links that open in a new tab.
  const onCreated = (tab: { id?: number; openerTabId?: number }) => {
    if (tab.openerTabId === tabId) opened = tab.id;
  };
  browser.tabs.onCreated.addListener(onCreated);

  async function observe(): Promise<Observation> {
    const current = await browser.tabs.get(tabId);
    const tabs = (await browser.tabs.query({ windowId: current.windowId })).map((t) => ({
      id: t.id!,
      title: (t.title ?? '').slice(0, 80),
      url: (t.url ?? '').slice(0, 150),
      current: t.id === tabId,
    }));
    try {
      const snapshot = await send<PageSnapshot>(tabId, { type: 'aura:snapshot' });
      return { ...snapshot, tabs };
    } catch {
      return {
        documentId: '',
        url: current.url ?? '',
        title: current.title ?? '',
        text: '',
        elements: [],
        tabs,
        note: 'This page cannot be read (browser page or store page). Navigate elsewhere.',
      };
    }
  }

  async function perform(action: BrowserAction, before: Observation): Promise<ActionResult> {
    const ok = (detail: string): ActionResult => ({ ok: true, detail });
    switch (action.name) {
      case 'navigate':
        await browser.tabs.update(tabId, { url: action.input.url });
        await settle(tabId);
        return ok(`Now at ${(await browser.tabs.get(tabId)).url}`);
      case 'open_tab': {
        const tab = await browser.tabs.create({ url: action.input.url });
        tabId = tab.id!;
        await settle(tabId);
        return ok(`Opened tab ${tabId}`);
      }
      case 'switch_tab':
        await browser.tabs.update(action.input.tabId, { active: true });
        tabId = action.input.tabId;
        return ok(`Switched to tab ${tabId}`);
      case 'close_tab': {
        await browser.tabs.remove(action.input.tabId);
        if (action.input.tabId === tabId) {
          const [active] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
          if (active?.id) tabId = active.id;
        }
        return ok('Tab closed');
      }
      case 'go_back':
        await browser.tabs.goBack(tabId);
        await settle(tabId);
        return ok('Went back');
      case 'go_forward':
        await browser.tabs.goForward(tabId);
        await settle(tabId);
        return ok('Went forward');
      case 'wait':
        await sleep(action.input.ms);
        return ok(`Waited ${action.input.ms} ms`);
    }

    const command: PageCommand =
      action.name === 'scroll'
        ? { documentId: before.documentId, action: { name: 'scroll', direction: action.input.direction } }
        : {
            documentId: before.documentId,
            ref: action.input.ref,
            expectedName: before.elements.find((e) => e.ref === action.input.ref)?.name,
            action:
              action.name === 'click'
                ? { name: 'click' }
                : action.name === 'type'
                  ? { name: 'type', text: action.input.text, submit: action.input.submit }
                  : { name: 'select', value: action.input.value },
          };

    opened = undefined;
    const result = await send<ActionResult>(tabId, { type: 'aura:run', command });
    await settle(tabId);
    if (opened) {
      tabId = opened;
      await settle(tabId);
      return ok(`${result.detail}; it opened a new tab, now working there`);
    }
    return result;
  }

  return { observe, perform, dispose: () => browser.tabs.onCreated.removeListener(onCreated) };
}
