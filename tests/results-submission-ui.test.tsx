import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { JSDOM } from 'jsdom';
import { act } from 'react';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.defineProperties(globalThis, {
  window: { value: dom.window, configurable: true },
  self: { value: dom.window, configurable: true },
  document: { value: dom.window.document, configurable: true },
  navigator: { value: dom.window.navigator, configurable: true },
  HTMLElement: { value: dom.window.HTMLElement, configurable: true },
  HTMLFormElement: { value: dom.window.HTMLFormElement, configurable: true },
  DocumentFragment: { value: dom.window.DocumentFragment, configurable: true },
  MutationObserver: { value: dom.window.MutationObserver, configurable: true },
  localStorage: { value: dom.window.localStorage, configurable: true },
  getComputedStyle: { value: dom.window.getComputedStyle.bind(dom.window), configurable: true },
  IS_REACT_ACT_ENVIRONMENT: { value: true, configurable: true },
  fetch: { value: async () => new Response(null, { status: 404 }), configurable: true },
});
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
process.env.NEXT_PUBLIC_CORRECTIONS_EMAIL_DOMAIN = 'example.org';
after(() => dom.window.close());

test('submits team and leg columns despite warnings', async () => {
  const { createRoot } = await import('react-dom/client');
  const { default: ResultsSubmitDialog } = await import('../src/components/ResultsSubmitDialog');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const originalClick = dom.window.HTMLAnchorElement.prototype.click;
  let mailto = '';
  dom.window.HTMLAnchorElement.prototype.click = function () { mailto = this.href; };
  try {
    await act(async () => root.render(
      <ResultsSubmitDialog open onClose={() => {}} raceId="TestRace" raceTitle="Test Race" />
    ));
    const target = container.querySelector('[aria-label^="Drop a results file"]');
    assert.ok(target);
    const event = new dom.window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: {
      getData: () => [
        'Position,Name,Club,Category,Time,Team,Leg',
        '1,Alice,Hill Club,F,30:00,Hill A,Leg-1',
        '2,Bob,Hill Club,M,31:00,Hill A,Leg-X',
        '3,Carol,Other Club,F,32:00,Other A,Leg-1',
        '4,Dan,Other Club,M,33:00,Other A,Leg-2',
      ].join('\n'),
    } });
    await act(async () => target.dispatchEvent(event));
    assert.match(container.textContent ?? '', /Unusual leg value 'Leg-X'/);
    assert.match(container.textContent ?? '', /0 error\(s\), 1 warning\(s\)/);
    assert.equal(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled, false);
    await act(async () => container.querySelector('form')?.dispatchEvent(
      new dom.window.Event('submit', { bubbles: true, cancelable: true })
    ));
    const body = decodeURIComponent(mailto);
    assert.match(body, /Position,Name,Club,Category,Time,Team,Leg/);
    assert.match(body, /Alice,Hill Club,F,30:00,Hill A,1/);
    assert.match(body, /Bob,Hill Club,M,31:00,Hill A,Leg-X/);
  } finally {
    dom.window.HTMLAnchorElement.prototype.click = originalClick;
    await act(async () => root.unmount());
    container.remove();
  }
});
