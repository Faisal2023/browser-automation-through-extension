// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPageAgent } from '../src';

beforeEach(() => {
  document.body.innerHTML = `
    <form method="post">
      <label for="n">Your name</label><input id="n">
      <input type="password" aria-label="Password" value="hunter2">
      <select aria-label="Country"><option value="uk">United Kingdom</option><option value="bd">Bangladesh</option></select>
      <button>Send</button>
    </form>
    <div style="display:none"><button>Hidden</button></div>`;
});

const find = (agent: ReturnType<typeof createPageAgent>, name: string) => {
  const snap = agent.snapshot();
  return { snap, el: snap.elements.find((e) => e.name === name)! };
};

describe('page agent', () => {
  it('lists visible controls and never exposes secrets', () => {
    const snap = createPageAgent().snapshot();
    expect(snap.elements.map((e) => e.name)).toEqual(['Your name', 'Password', 'Country', 'Send']);
    expect(JSON.stringify(snap)).not.toContain('hunter2');
    expect(snap.elements.at(-1)).toMatchObject({ submits: true, formMethod: 'post' });
  });

  it('types, selects and clicks', () => {
    const agent = createPageAgent();
    const name = find(agent, 'Your name');
    const documentId = name.snap.documentId;
    expect(agent.run({ documentId, ref: name.el.ref, action: { name: 'type', text: 'Sam' } }).ok).toBe(true);
    expect(document.querySelector<HTMLInputElement>('#n')!.value).toBe('Sam');

    const country = find(agent, 'Country').el;
    agent.run({ documentId, ref: country.ref, action: { name: 'select', value: 'Bangladesh' } });
    expect(document.querySelector('select')!.value).toBe('bd');

    const onClick = vi.fn((e: Event) => e.preventDefault());
    document.querySelector('button')!.addEventListener('click', onClick);
    agent.run({ documentId, ref: find(agent, 'Send').el.ref, action: { name: 'click' } });
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('refuses stale documents, relabelled elements and secret fields', () => {
    const agent = createPageAgent();
    const { snap, el } = find(agent, 'Send');
    const click = { name: 'click' } as const;
    expect(agent.run({ documentId: 'old', ref: el.ref, action: click }).ok).toBe(false);

    document.querySelector('button')!.textContent = 'Delete account';
    expect(
      agent.run({ documentId: snap.documentId, ref: el.ref, expectedName: 'Send', action: click }).ok,
    ).toBe(false);

    const pw = find(agent, 'Password').el;
    expect(
      agent.run({ documentId: snap.documentId, ref: pw.ref, action: { name: 'type', text: 'x' } }).ok,
    ).toBe(false);
  });
});
