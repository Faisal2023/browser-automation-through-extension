import type { Action } from './actions';
import type { Observation, PageElement } from './types';

export type Verdict =
  | { kind: 'allow' }
  | { kind: 'confirm'; reason: string }
  | { kind: 'deny'; reason: string };

export interface PolicyOptions {
  /** Ask before every click, keystroke and selection. */
  strict: boolean;
}

// English-only heuristic. A label it misses is not protected unless strict mode is on.
const CONSEQUENTIAL =
  /\b(send|submit|post|publish|tweet|reply|pay|buy|purchase|order|checkout|subscribe|unsubscribe|delete|remove|discard|deactivate|cancel (?:plan|account|order|subscription)|transfer|confirm|accept|agree|sign ?up|register|invite|connect|follow|apply|book|install|authori[sz]e|allow|merge|deploy|archive|log ?out|sign ?out)\b/i;

const allow: Verdict = { kind: 'allow' };

function checkUrl(raw: string, currentUrl: string): Verdict {
  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return { kind: 'deny', reason: `"${raw}" is not an absolute URL` };
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return { kind: 'deny', reason: `Only http(s) pages can be opened, not ${target.protocol}` };
  }
  let sameOrigin = false;
  try {
    sameOrigin = new URL(currentUrl).origin === target.origin;
  } catch {
    /* the current page has no usable URL */
  }
  // A long query string to another site can carry page data out (prompt injection).
  if (!sameOrigin && target.search.length + target.hash.length > 200) {
    return { kind: 'confirm', reason: `Open ${target.origin} with a large amount of data in the URL?` };
  }
  return allow;
}

const label = (el: PageElement) => `${el.role} "${el.name || '(no label)'}"`;

export function assess(action: Action, page: Observation, options: PolicyOptions): Verdict {
  if (action.name === 'navigate' || action.name === 'open_tab') {
    return checkUrl(action.input.url, page.url);
  }
  if (action.name === 'close_tab') {
    const tab = page.tabs.find((t) => t.id === action.input.tabId);
    return { kind: 'confirm', reason: `Close the tab "${tab?.title ?? action.input.tabId}"?` };
  }
  if (action.name !== 'click' && action.name !== 'type' && action.name !== 'select') return allow;

  const el = page.elements.find((e) => e.ref === action.input.ref);
  if (!el) return { kind: 'deny', reason: `No element ${action.input.ref} on the current page` };
  if (el.disabled) return { kind: 'deny', reason: `${label(el)} is disabled` };

  if (action.name === 'type') {
    if (el.sensitive) {
      return { kind: 'deny', reason: 'AURA does not fill password, card or one-time-code fields' };
    }
    if (action.input.submit && el.formMethod !== 'get' && el.role !== 'searchbox') {
      return { kind: 'confirm', reason: `Type into ${label(el)} and press Enter?` };
    }
  }

  if (action.name === 'click') {
    const risky = CONSEQUENTIAL.test(el.name) || (el.submits && el.formMethod !== 'get');
    if (risky) return { kind: 'confirm', reason: `Click ${label(el)} on ${page.url}?` };
  }

  if (options.strict) {
    return { kind: 'confirm', reason: `${action.name} on ${label(el)}?` };
  }
  return allow;
}
