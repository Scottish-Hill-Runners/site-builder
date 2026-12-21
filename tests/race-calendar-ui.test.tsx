import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SearchParamsContext } from 'next/dist/shared/lib/hooks-client-context.shared-runtime';

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost/',
});
Object.defineProperties(globalThis, {
  window: { value: dom.window, configurable: true },
  self: { value: dom.window, configurable: true },
  document: { value: dom.window.document, configurable: true },
  navigator: { value: dom.window.navigator, configurable: true },
  HTMLElement: { value: dom.window.HTMLElement, configurable: true },
  HTMLFormElement: { value: dom.window.HTMLFormElement, configurable: true },
  DocumentFragment: { value: dom.window.DocumentFragment, configurable: true },
  MutationObserver: { value: dom.window.MutationObserver, configurable: true },
  ResizeObserver: {
    value: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    configurable: true,
  },
  getComputedStyle: { value: dom.window.getComputedStyle.bind(dom.window), configurable: true },
  IS_REACT_ACT_ENVIRONMENT: { value: true, configurable: true },
});
dom.window.HTMLElement.prototype.scrollTo = () => {};
dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
after(() => dom.window.close());

test('calendar PDF selection applies year, remaining dates, and race filters', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-01T12:00:00') });
  const calendar = [
    { Date: '2025-01-01', raceName: 'Previous Race', distance: 5 },
    { Date: '2027-01-01', raceName: 'Next Race', distance: 5 },
    { Date: '2026-05-01', raceName: 'Past Race', distance: 5, climb: 150 },
    { Date: '2026-10-01', raceName: 'Today Race', distance: 5, climb: 300, championships: { test: 'Test Series' } },
    { Date: '2026-10-02', raceName: 'Long Race', distance: 30, climb: 1800 },
    { Date: '2026-10-03', raceName: 'Missing Distance' },
    { Date: '2028-02-31', raceName: 'Invalid Date' },
  ];
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (url: string) => {
      if (url === '/asset-manifest.json') return Response.json({ files: {} });
      if (url === '/calendar.json.gz') return new Response(gzipSync(JSON.stringify(calendar)));
      return new Response(null, { status: 404 });
    },
  });
  const { default: CalendarPageClient } = await import('../src/app/calendar/calendar-page-client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(<CalendarPageClient />));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    const selects = [...container.querySelectorAll('select')];
    assert.deepEqual([...selects[0].options].map((option) => option.value), ['2025', '2026', '2027']);
    const section = container.querySelector('[aria-labelledby="pdf-heading"]');
    assert.ok(section);
    const setSelect = (select: HTMLSelectElement, value: string) => {
      act(() => {
        select.value = value;
        select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      });
    };
    const clickChip = (title: string) => {
      const chip = container.querySelector<HTMLButtonElement>(`button[title="${title}"]`);
      assert.ok(chip);
      act(() => chip.click());
    };
    assert.match(section.textContent ?? '', /4 races selected/);
    assert.equal(selects[1].disabled, false);
    clickChip('Short (< 10 km)');
    assert.match(section.textContent ?? '', /2 races selected/);
    setSelect(selects[1], 'remaining');
    assert.match(section.textContent ?? '', /1 race selected/);
    clickChip('Category A (≥ 50 m/km)');
    assert.match(section.textContent ?? '', /1 race selected/);
    setSelect(selects[0], '2027');
    assert.equal(selects[1].value, 'year');
    assert.equal(selects[1].disabled, true);
    assert.match(section.textContent ?? '', /0 races selected/);
    assert.equal(section.querySelector<HTMLButtonElement>('button')?.disabled, true);
    clickChip('Category A (≥ 50 m/km)');
    assert.match(section.textContent ?? '', /1 race selected/);
    setSelect(selects[0], '2026');
    assert.equal(selects[1].disabled, false);
    assert.equal(selects[1].value, 'year');
    assert.match(section.textContent ?? '', /2 races selected/);
    setSelect(selects[1], 'remaining');
    assert.match(section.textContent ?? '', /1 race selected/);
    setSelect(selects[0], '2025');
    assert.equal(selects[1].disabled, true);
    assert.equal(selects[1].value, 'year');
    assert.match(section.textContent ?? '', /1 race selected/);
    setSelect(selects[0], '2026');
    setSelect(selects[1], 'remaining');
    t.mock.timers.setTime(new Date('2027-01-01T12:00:00').getTime());
    clickChip('Category A (≥ 50 m/km)');
    assert.equal(selects[1].disabled, true);
    assert.equal(selects[1].value, 'year');
    setSelect(selects[0], '2027');
    assert.equal(selects[1].disabled, false);
    assert.equal(selects[1].value, 'year');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

test('race results check uses the latest current-year date without hiding the next race', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-01T12:00:00Z') });
  const originalDomain = process.env.NEXT_PUBLIC_CORRECTIONS_EMAIL_DOMAIN;
  process.env.NEXT_PUBLIC_CORRECTIONS_EMAIL_DOMAIN = 'example.com';
  const { default: RacePageClient } = await import('../src/app/races/[raceId]/race-page-client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let calendar = [
    { Date: '2027-05-01', raceId: 'TestRace' },
    { Date: '2026-04-01', raceId: 'TestRace' },
    { Date: '2026-05-01', raceId: 'TestRace' },
    { Date: '2026-09-01', raceId: 'AnotherRace' },
    { Date: '2025-05-01', raceId: 'TestRace' },
  ];
  let results: object[] = [];
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    value: async (url: string) => {
      if (url === '/asset-manifest.json') return Response.json({ files: {} });
      if (url === '/calendar.json.gz') return new Response(gzipSync(JSON.stringify(calendar)));
      if (url === '/results/TestRace.json.gz') {
        return new Response(gzipSync(JSON.stringify({
          info: { title: 'Test Race', venue: 'Hills', distance: 10 },
          contents: '', results, hasGpx: false,
        })));
      }
      return new Response(null, { status: 404 });
    },
  });
  async function renderPage() {
    await act(async () => {
      root.render(
        <SearchParamsContext.Provider value={new URLSearchParams()}>
          <RacePageClient raceId="TestRace" hasReports={false} />
        </SearchParamsContext.Provider>
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  }
  async function resetPage() {
    await act(async () => root.render(null));
    dom.window.localStorage.clear();
  }
  function clickTab(label: string) {
    const button = [...container.querySelectorAll('button')].find((item) => item.textContent?.trim() === label);
    assert.ok(button);
    act(() => button.click());
  }
  try {
    dom.window.localStorage.clear();
    await renderPage();
    assert.match(container.textContent ?? '', /Next race date:\s*1 May 2027/);
    clickTab('Results');
    assert.match(container.textContent ?? '', /Results for the race on 1 May 2026 have not been uploaded yet/);

    await resetPage();
    calendar = [
      { Date: '2027-05-01', raceId: 'TestRace' },
      { Date: '2026-12-01', raceId: 'TestRace' },
      { Date: '2026-10-15', raceId: 'TestRace' },
      { Date: '2026-10-02', raceId: 'AnotherRace' },
      { Date: '2026-05-01', raceId: 'TestRace' },
    ];
    await renderPage();
    assert.match(container.textContent ?? '', /Next race date:\s*15 October 2026/);
    clickTab('Update race info');
    assert.equal(container.querySelector<HTMLInputElement>('#ri-race-date-0')?.value, '2026-10-15');
    assert.equal(container.querySelector<HTMLButtonElement>('dialog button[type="submit"]')?.disabled, true);

    await resetPage();
    calendar = [
      { Date: '2027-05-01', raceId: 'TestRace' },
      { Date: '2026-10-01', raceId: 'TestRace' },
      { Date: '2026-09-01', raceId: 'TestRace' },
    ];
    await renderPage();
    assert.match(container.textContent ?? '', /Next race date:\s*1 October 2026/);

    await resetPage();
    calendar = [
      { Date: '2028-05-01', raceId: 'TestRace' },
      { Date: '2027-05-01', raceId: 'TestRace' },
      { Date: '2025-05-01', raceId: 'TestRace' },
    ];
    await renderPage();
    assert.match(container.textContent ?? '', /Next race date:\s*1 May 2027/);
    clickTab('Results');
    assert.doesNotMatch(container.textContent ?? '', /have not been uploaded yet/);

    await resetPage();
    calendar = [{ Date: '2026-12-01', raceId: 'TestRace' }];
    await renderPage();
    assert.match(container.textContent ?? '', /Next race date:\s*1 December 2026/);
    clickTab('Results');
    assert.doesNotMatch(container.textContent ?? '', /have not been uploaded yet/);

    await resetPage();
    calendar = [{ Date: '2026-05-01', raceId: 'TestRace' }];
    results = [{ raceId: 'TestRace', year: '2026', position: 1, name: 'Runner', category: 'M', categoryPos: {}, time: '30:00' }];
    await renderPage();
    assert.doesNotMatch(container.textContent ?? '', /Next race date:/);
    clickTab('Results');
    assert.doesNotMatch(container.textContent ?? '', /have not been uploaded yet/);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    if (originalDomain === undefined) delete process.env.NEXT_PUBLIC_CORRECTIONS_EMAIL_DOMAIN;
    else process.env.NEXT_PUBLIC_CORRECTIONS_EMAIL_DOMAIN = originalDomain;
  }
});
