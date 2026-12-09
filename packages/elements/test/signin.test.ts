import { createSigport, defineAdapter, type PageScope } from '@sigport/core';
import { all } from '@sigport/core/all';
import { PrivateKeySigner } from 'applesauce-signers';
import { describe, expect, it } from 'vitest';
import '../src/define.js';
import { appsHidden, hideAppsConverter, type SigportSignIn } from '../src/signin.js';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function mount(scope: PageScope): Promise<SigportSignIn> {
  const element = document.createElement('sigport-signin') as SigportSignIn;
  element.sigport = createSigport({ adapters: all(), storage: null, scope, waitMs: 5 });
  document.body.append(element);
  await element.sigport.detect();
  await element.updateComplete;
  return element;
}

const rows = (element: SigportSignIn) => [...element.shadowRoot!.querySelectorAll<HTMLButtonElement>('.pane.list button.row')];

describe('<sigport-signin>', () => {
  it('lists the ways to sign in, the extension first when there is one, and signs in with it', async () => {
    const key = new PrivateKeySigner();
    const nostr = { getPublicKey: () => key.getPublicKey(), signEvent: (t: never) => key.signEvent(t) };
    Object.assign(globalThis, { nostr });
    const element = await mount({ nostr, alby: {} } as unknown as PageScope);
    const ids = rows(element).map((row) => row.dataset.adapter);
    expect(ids[0]).toBe('extension');
    expect(ids).toContain('remote');
    expect(rows(element)[0]!.textContent).toContain('Alby is ready in this browser');

    const signedIn = new Promise<string>((resolve) => element.addEventListener('sigport-signin', (event) => resolve((event as CustomEvent).detail.account.pubkey)));
    rows(element)[0]!.click();
    expect(await signedIn).toBe(await key.getPublicKey());
    delete (globalThis as Record<string, unknown>).nostr;
    element.remove();
  });

  it('slides to the extension list when none is installed', async () => {
    const element = await mount({} as PageScope);
    const extensionRow = rows(element).find((row) => row.dataset.adapter === 'extension')!;
    expect(extensionRow.disabled).toBe(false);
    extensionRow.click();
    await tick();
    await element.updateComplete;
    const detail = element.shadowRoot!.querySelector('.pane.detail')!;
    expect(element.shadowRoot!.querySelector('.track')!.classList.contains('deep')).toBe(true);
    expect(detail.textContent).toContain('Browser extensions');
    expect(detail.textContent).toContain('nos2x');
    expect(detail.querySelector('a.side[href*="getalby"]')).not.toBeNull();
    element.remove();
  });

  it('draws an adapter form from its view and shows errors in plain words', async () => {
    const element = await mount({} as PageScope);
    await element.sigport!.choose('readonly');
    await element.updateComplete;
    const input = element.shadowRoot!.querySelector<HTMLInputElement>('.pane.detail input[name="person"]')!;
    expect(input).not.toBeNull();
    input.value = 'nope';
    element.shadowRoot!.querySelector<HTMLFormElement>('.pane.detail form')!.requestSubmit();
    await tick();
    await element.updateComplete;
    expect(element.shadowRoot!.querySelector('.pane.detail .error')?.textContent).toMatch(/not an identity/);
    element.remove();
  });

  it('names every field in compact mode, where the labels are hidden', async () => {
    const element = await mount({} as PageScope);
    element.compact = true;
    await element.updateComplete;
    const checked: string[] = [];
    for (const adapter of element.sigport!.adapters) {
      try {
        await element.sigport!.choose(adapter.id);
      } catch {
        continue;
      }
      await tick();
      await element.updateComplete;
      for (const input of element.shadowRoot!.querySelectorAll<HTMLInputElement>('.pane.detail form input')) {
        checked.push(`${adapter.id}:${input.name}`);
        expect(input.placeholder, `${adapter.id}:${input.name} has no visible name`).not.toBe('');
      }
      element.sigport!.back();
    }
    expect(checked).toContain('local:password');
    expect(checked).toContain('local:confirm');
    element.remove();
  });
  it('reads hide-apps as all adapters or a list of them', () => {
    expect(hideAppsConverter.fromAttribute(null)).toBe(false);
    expect(hideAppsConverter.fromAttribute('')).toBe(true);
    expect(hideAppsConverter.fromAttribute('extension, remote')).toEqual(['extension', 'remote']);
    expect(appsHidden(true, 'remote')).toBe(true);
    expect(appsHidden(['extension'], 'remote')).toBe(false);
    expect(appsHidden('extension', 'extension')).toBe(true);
  });

  it('hides one adapter\'s apps: a missing extension is disabled and links to NIP-07', async () => {
    const element = document.createElement('sigport-signin') as SigportSignIn;
    element.setAttribute('hide-apps', 'extension');
    document.body.append(element);
    await element.updateComplete;
    await element.sigport!.detect();
    await element.updateComplete;
    expect(element.sigport!.adapter('extension')?.catalog?.length ?? 0).toBe(0);
    expect(element.sigport!.adapter('remote')?.catalog?.length).toBeGreaterThan(0);
    const extensionRow = rows(element).find((row) => row.dataset.adapter === 'extension')!;
    expect(extensionRow.disabled).toBe(true);
    expect(extensionRow.textContent).toContain('None found');
    expect(extensionRow.closest('li')!.querySelector('a.side[href*="07.md"]')).not.toBeNull();
    element.remove();
  });

  it('draws no chevrons, and side squares only where asked', async () => {
    const element = await mount({} as PageScope);
    const list = () => element.shadowRoot!.querySelector('.pane.list')!;
    expect(list().querySelector('.chev')).not.toBeNull();
    element.hideChevrons = true;
    await element.updateComplete;
    expect(list().querySelector('.chev')).toBeNull();

    // Every row the plan gives a side to: usable ones only lose theirs under `disabled`.
    // A usable wallet with an info link gets a square too, until `disabled`.
    const wallet = defineAdapter({ id: 'wallet', kind: 'wallet', label: 'Wallet', note: 'Test', links: { info: 'https://example.com/wallet' }, detect: () => 'ready', connect: async () => { throw new Error('unused'); } });
    element.hideApps = 'extension';
    element.sigport = createSigport({ adapters: [wallet, ...all({ extension: { apps: false } })], storage: null, scope: {} as PageScope, waitMs: 5 });
    await element.updateComplete;
    await element.sigport.detect();
    await element.updateComplete;
    const sides = () => [...list().querySelectorAll('.side')].map((side) => (side.closest('li')!.querySelector('button.row') as HTMLButtonElement).disabled);
    expect(sides()).toContain(true);
    expect(sides()).toContain(false);
    expect(list().querySelector('a.side[href="https://example.com/wallet"]')).not.toBeNull();
    element.sides = 'disabled';
    await element.updateComplete;
    expect(sides().length).toBeGreaterThan(0);
    expect(sides().every(Boolean)).toBe(true);
    expect(list().querySelector('a.side[href="https://example.com/wallet"]')).toBeNull();
    element.sides = 'none';
    await element.updateComplete;
    expect(sides()).toEqual([]);
    element.remove();
  });

  it('names each row\'s emphasis, adapter and state as parts', async () => {
    const element = await mount({} as PageScope);
    const parts = (id: string) => rows(element).find((row) => row.dataset.adapter === id)!.getAttribute('part')!.split(' ');
    for (const row of rows(element)) {
      const list = row.getAttribute('part')!.split(' ');
      expect(list.slice(0, 3)).toEqual(['row', `row-${[...row.classList].find((c) => ['top', 'likely', 'quiet'].includes(c))}`, `row-${row.dataset.adapter}`]);
    }
    expect(parts('guest')).toContain('row-dashed');
    expect(parts('remote')).not.toContain('row-disabled');
    // No extension and no apps list: the extension row can't be used.
    element.sigport = createSigport({ adapters: all({ extension: { apps: false } }), storage: null, scope: {} as PageScope, waitMs: 5 });
    await element.updateComplete;
    await element.sigport.detect();
    await element.updateComplete;
    expect(parts('extension')).toContain('row-disabled');
    element.remove();
  });

  it('names the list and its items as parts, so a page can lay them out as a grid', async () => {
    const element = await mount({} as PageScope);
    const list = element.shadowRoot!.querySelector('.pane.list ul[part~="list"]')!;
    expect(list).not.toBeNull();
    for (const row of rows(element)) {
      const emphasis = [...row.classList].find((c) => ['top', 'likely', 'quiet'].includes(c));
      expect(row.closest('li')!.getAttribute('part')).toBe(`item item-${emphasis}`);
    }
    const toggle = list.querySelector('li.toggle');
    if (toggle) expect(toggle.getAttribute('part')).toBe('item item-toggle');
    element.remove();
  });

  it('names each adapter\'s tile as a part', async () => {
    const element = await mount({} as PageScope);
    const remote = rows(element).find((row) => row.dataset.adapter === 'remote')!;
    expect(remote.querySelector('.tile')!.getAttribute('part')).toBe('tile tile-remote');
    element.remove();
  });

  it('lets the page name an account through a slot', async () => {
    const element = await mount({} as PageScope);
    const pubkey = 'ab'.repeat(32);
    await element.sigport!.choose('readonly');
    await element.sigport!.run('continue', { person: pubkey });
    await tick();
    await element.updateComplete;
    const slot = element.shadowRoot!.querySelector<HTMLSlotElement>(`.pane.list h2 slot[name="account-${pubkey}"]`);
    expect(slot).not.toBeNull();
    expect(slot!.textContent).toContain(pubkey.slice(0, 8));
    element.remove();
  });
  async function openView(attributes: Record<string, string>, id: string, configure?: (element: SigportSignIn) => void): Promise<{ element: SigportSignIn; detail: Element }> {
    const element = document.createElement('sigport-signin') as SigportSignIn;
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    configure?.(element);
    document.body.append(element);
    await element.updateComplete;
    await element.sigport!.detect();
    await element.updateComplete;
    element.shadowRoot!.querySelector<HTMLButtonElement>(`.pane.list button.row[data-adapter="${id}"]`)!.click();
    await tick();
    await element.updateComplete;
    return { element, detail: element.shadowRoot!.querySelector('.pane.detail')! };
  }

  it('under manual-pairing paste-first, shows the paste field with an "Or pair" button, and nothing else until it is pressed', async () => {
    const { element, detail } = await openView({ 'manual-pairing': '', 'paste-first': '', 'hide-apps': '', 'back': 'actions' }, 'remote');
    const actions = detail.querySelector('form .actions')!;
    const words = [...actions.querySelectorAll('button')].map((button) => button.textContent!.trim());
    expect(words).toEqual(['Connect', 'Or pair from the signer', 'Back']);
    expect(detail.querySelector('.or')).toBeNull();
    expect(detail.querySelector('figure.qr')).toBeNull();
    expect(detail.querySelector('button.row')).toBeNull();
    expect(element.sigport!.getState().pairing).toBeNull();

    actions.querySelector<HTMLButtonElement>('[part~="pair"]')!.click();
    await tick();
    await element.updateComplete;
    expect(element.sigport!.getState().pairing).not.toBeNull();
    expect(detail.querySelector('[part~="pair"]')).toBeNull();
    expect(detail.textContent).toContain('or pair from the signer');
    const form = detail.querySelector('form')!;
    expect(form.compareDocumentPosition(detail.querySelector('figure.qr')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    element.remove();
  });

  it('holds back the pairing code under manual-pairing with a session the page passed in', async () => {
    const element = document.createElement('sigport-signin') as SigportSignIn;
    element.setAttribute('manual-pairing', '');
    element.setAttribute('hide-chevrons', '');
    element.sigport = createSigport({ adapters: all(), storage: null, scope: {} as PageScope, waitMs: 5 });
    document.body.append(element);
    await element.sigport.detect();
    await element.updateComplete;
    rows(element).find((row) => row.dataset.adapter === 'remote')!.click();
    await tick();
    await element.updateComplete;
    expect(element.sigport.getState().screen).toEqual({ name: 'view', adapter: 'remote' });
    expect(element.sigport.getState().pairing).toBeNull();
    const pair = element.shadowRoot!.querySelector('.pane.detail button.row[part~="row-pairing"]')!;
    expect(pair.textContent).toContain('Show a pairing code');
    expect(pair.querySelector('.chev')).toBeNull();
    element.remove();
  });

  it('names a row\'s name and note, the toggle, and field labels as parts', async () => {
    const element = await mount({} as PageScope);
    const row = rows(element).find((button) => button.dataset.adapter === 'readonly')!;
    expect(row.querySelector('[part~="name"]')!.textContent).toBe('Read-only');
    expect(row.querySelector('[part~="note"]')!.textContent).toBe('See as anyone, sign nothing');
    const toggle = element.shadowRoot!.querySelector('.pane.list [part~="toggle"]');
    expect(toggle?.tagName).toBe('BUTTON');
    await element.sigport!.choose('readonly');
    await element.updateComplete;
    expect(element.shadowRoot!.querySelector('.pane.detail [part~="field"] [part~="label"]')!.textContent).toBe('Identity');
    element.remove();
  });

  it('keeps the list\'s header on a view under keep-header, with the view\'s title as a sub-heading', async () => {
    const { element, detail } = await openView({ 'keep-header': '' }, 'local');
    const header = detail.querySelector('header')!;
    expect(header.querySelector('.label')!.textContent).toBe('Sign in');
    expect(header.querySelector('[part~="title"]')!.textContent).toBe('Choose how to sign in');
    expect(header.querySelector('[part~="lede"]')!.textContent).toContain('Your key stays with you');
    const sub = detail.querySelector('[part~="view-title"]')!;
    expect(sub.textContent).toBe('Create a local identity');
    expect(sub.getAttribute('part')).toBe('view-title');
    expect(header.compareDocumentPosition(sub) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    element.remove();

    // Without it, the view's title takes the header's place, and is named both ways.
    const plain = await openView({}, 'local');
    expect(plain.detail.querySelector('header [part~="title"]')!.textContent).toBe('Create a local identity');
    expect(plain.detail.querySelector('header [part~="view-title"]')).not.toBeNull();
    expect(plain.detail.querySelector('.back[part~="back"]')).not.toBeNull();
    plain.element.remove();
  });

  it('puts Back among the actions under back="actions", and gives screens without buttons a row for it', async () => {
    const { element, detail } = await openView({ back: 'actions' }, 'readonly');
    expect(detail.querySelector('button.back')).toBeNull();
    const buttons = [...detail.querySelectorAll('form .actions button')].map((button) => button.textContent!.trim());
    expect(buttons).toEqual(['Continue', 'Back']);
    detail.querySelector<HTMLButtonElement>('[part~="back"]')!.click();
    await tick();
    expect(element.sigport!.getState().screen.name).toBe('list');
    element.remove();

    const catalog = await openView({ back: 'actions' }, 'extension');
    const last = [...catalog.detail.children].at(-1)!;
    expect(last.querySelector('[part~="back"]')!.textContent!.trim()).toBe('Back');
    catalog.element.remove();
  });

  it('draws the view note before the buttons under view-note="before", as a part', async () => {
    const { element, detail } = await openView({ 'view-note': 'before' }, 'local');
    const note = detail.querySelector('[part~="view-note"]')!;
    expect(note.textContent).toContain('encrypted with this password');
    const actions = detail.querySelector('form .actions')!;
    expect(note.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(detail.querySelector('form')!.contains(note)).toBe(true);
    element.remove();

    const after = await openView({}, 'local');
    const afterNote = after.detail.querySelector('[part~="view-note"]')!;
    expect(after.detail.querySelector('form .actions')!.compareDocumentPosition(afterNote) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    after.element.remove();
  });

  it('puts the page\'s words in place of an adapter\'s with `views`', async () => {
    const { element, detail } = await openView({ 'manual-pairing': '', 'paste-first': '' }, 'remote', (panel) => {
      panel.views = {
        remote: { title: 'Connect a remote signer', lede: '', fields: { code: { label: 'Pairing code', placeholder: 'paste the code your signer shows' } }, actions: { connect: 'Link' } },
      };
    });
    expect(detail.querySelector('[part~="view-title"]')!.textContent).toBe('Connect a remote signer');
    expect(detail.querySelector('[part~="view-lede"]')).toBeNull();
    const input = detail.querySelector<HTMLInputElement>('input[name="code"]')!;
    expect(input.placeholder).toBe('paste the code your signer shows');
    expect(detail.querySelector('[part~="label"]')!.textContent).toBe('Pairing code');
    expect(detail.querySelector('button[type="submit"]')!.textContent!.trim()).toBe('Link');
    element.remove();
  });
});
