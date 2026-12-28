import type { ActionResult, Observation, PageElement } from '@unrld-aura/agent-core';

export type PageSnapshot = Omit<Observation, 'tabs'>;

export interface PageCommand {
  documentId: string;
  ref?: string;
  /** Label seen when the action was approved; the element must still carry it. */
  expectedName?: string;
  action:
    | { name: 'click' }
    | { name: 'type'; text: string; submit?: boolean }
    | { name: 'select'; value: string }
    | { name: 'scroll'; direction: 'up' | 'down' };
}

const INTERACTIVE =
  'a[href], button, input:not([type=hidden]), textarea, select, summary, [contenteditable=""], [contenteditable=true], ' +
  '[role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=radio], [role=switch], [role=option], [role=combobox], [role=textbox]';

const squash = (s: string | null | undefined, max = 120) =>
  (s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function isVisible(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return false;
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

function roleOf(el: Element): string {
  const explicit = el.getAttribute('role');
  if (explicit) return explicit;
  if (el instanceof HTMLAnchorElement) return 'link';
  if (el instanceof HTMLSelectElement) return 'combobox';
  if (el instanceof HTMLTextAreaElement) return 'textbox';
  if (el instanceof HTMLInputElement) {
    if (['button', 'submit', 'reset', 'image'].includes(el.type)) return 'button';
    if (el.type === 'checkbox' || el.type === 'radio') return el.type;
    return el.type === 'search' ? 'searchbox' : 'textbox';
  }
  if (el instanceof HTMLElement && el.isContentEditable) return 'textbox';
  return 'button';
}

function nameOf(el: Element): string {
  const labelledBy = el
    .getAttribute('aria-labelledby')
    ?.split(/\s+/)
    .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '')
    .join(' ');
  const labels = 'labels' in el ? (el as HTMLInputElement).labels : null;
  const buttonValue =
    el instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(el.type) ? el.value : '';
  const isField = el.matches('input, textarea, select, [contenteditable]');
  return squash(
    el.getAttribute('aria-label') ||
      labelledBy ||
      labels?.[0]?.textContent ||
      buttonValue ||
      (isField ? '' : el.textContent) ||
      el.getAttribute('placeholder') ||
      el.getAttribute('title') ||
      el.querySelector('img[alt]')?.getAttribute('alt') ||
      el.getAttribute('name'),
  );
}

function isSensitive(el: Element): boolean {
  const autocomplete = el.getAttribute('autocomplete') ?? '';
  if (/cc-|password|one-time-code/.test(autocomplete)) return true;
  if (el instanceof HTMLInputElement && el.type === 'password') return true;
  const hint = `${el.getAttribute('name')} ${el.id}`;
  return el.matches('input') && /passw|cvv|cvc|card.?num|\botp\b/i.test(hint);
}

export function createPageAgent(doc: Document = document) {
  const documentId = crypto.randomUUID();
  const refs = new WeakMap<Element, string>();
  const byRef = new Map<string, WeakRef<Element>>();
  let counter = 0;

  const refFor = (el: Element) => {
    let ref = refs.get(el);
    if (!ref) {
      ref = `e${++counter}`;
      refs.set(el, ref);
      byRef.set(ref, new WeakRef(el));
    }
    return ref;
  };

  function describe(el: Element): PageElement {
    const sensitive = isSensitive(el);
    const form = (el as HTMLInputElement).form ?? el.closest('form');
    const submits =
      !!form &&
      ((el instanceof HTMLButtonElement && el.type === 'submit') ||
        (el instanceof HTMLInputElement && (el.type === 'submit' || el.type === 'image')));
    const value =
      el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')
        ? el.checked ? 'checked' : 'unchecked'
        : el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
          ? el.value
          : '';
    const method = form?.getAttribute('method')?.toLowerCase();
    return {
      ref: refFor(el),
      role: roleOf(el),
      name: nameOf(el),
      value: sensitive || roleOf(el) === 'button' ? undefined : squash(value, 80) || undefined,
      inputType: el instanceof HTMLInputElement ? el.type : undefined,
      sensitive: sensitive || undefined,
      disabled: el.matches(':disabled, [aria-disabled=true]') || undefined,
      formMethod: form ? (method === 'post' || method === 'dialog' ? method : 'get') : undefined,
      submits: submits || undefined,
      href: el instanceof HTMLAnchorElement ? el.href.slice(0, 200) : undefined,
    };
  }

  function snapshot(maxElements = 200, maxText = 6000): PageSnapshot {
    const all = [...doc.querySelectorAll(INTERACTIVE)].filter(isVisible);
    const body = doc.body as HTMLElement | null;
    const fullText = (body?.innerText ?? body?.textContent ?? '').replace(/\n\s*\n+/g, '\n').trim();
    const cut: string[] = [];
    if (all.length > maxElements) cut.push(`${all.length - maxElements} more elements not listed`);
    if (fullText.length > maxText) cut.push('page text truncated');
    return {
      documentId,
      url: doc.location.href,
      title: doc.title,
      text: fullText.slice(0, maxText),
      elements: all.slice(0, maxElements).map(describe),
      note: cut.join('; ') || undefined,
    };
  }

  function setValue(el: HTMLInputElement | HTMLTextAreaElement, text: string) {
    // The native setter keeps React and other frameworks in sync.
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const fail = (detail: string): ActionResult => ({ ok: false, detail });

  function run(command: PageCommand): ActionResult {
    const { action } = command;
    if (command.documentId !== documentId) return fail('The page reloaded; look at it again');
    if (action.name === 'scroll') {
      doc.defaultView!.scrollBy(0, (action.direction === 'down' ? 1 : -1) * doc.defaultView!.innerHeight * 0.8);
      return { ok: true, detail: `Scrolled ${action.direction}` };
    }

    const el = command.ref ? byRef.get(command.ref)?.deref() : undefined;
    if (!(el instanceof HTMLElement) || !el.isConnected || !isVisible(el)) {
      return fail('That element is no longer on the page');
    }
    if (command.expectedName !== undefined && nameOf(el) !== command.expectedName) {
      return fail('That element changed since it was inspected; look at the page again');
    }
    el.scrollIntoView?.({ block: 'center' });

    if (action.name === 'click') {
      el.click();
      return { ok: true, detail: `Clicked "${command.expectedName ?? nameOf(el)}"` };
    }

    if (action.name === 'select') {
      if (!(el instanceof HTMLSelectElement)) return fail('Not a dropdown; click it instead');
      const option = [...el.options].find(
        (o) => o.value === action.value || squash(o.textContent) === action.value,
      );
      if (!option) return fail(`No option "${action.value}"`);
      el.value = option.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, detail: `Selected "${squash(option.textContent)}"` };
    }

    if (isSensitive(el)) return fail('Sensitive field');
    el.focus();
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (el.readOnly) return fail('The field is read-only');
      setValue(el, action.text);
      if (el.value !== action.text) return fail(`The field rejected the text (it now holds "${squash(el.value, 80)}")`);
    } else if (el.isContentEditable) {
      el.textContent = action.text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: action.text }));
    } else {
      return fail('Not a text field');
    }

    if (action.submit) {
      const init = { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true, cancelable: true };
      const handled = !el.dispatchEvent(new KeyboardEvent('keydown', init));
      el.dispatchEvent(new KeyboardEvent('keyup', init));
      // Synthetic Enter does not trigger native form submission.
      if (!handled && el instanceof HTMLInputElement) el.form?.requestSubmit();
    }
    return { ok: true, detail: action.submit ? 'Typed and pressed Enter' : 'Typed and verified the value' };
  }

  return { snapshot, run };
}
