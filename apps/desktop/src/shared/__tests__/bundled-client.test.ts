import { expect, test } from 'bun:test';
import { parseClientEntry } from '../bundled-client';

const BASE = 'vibekord-client://app/0.1.5/';

test('reads what the build output needs to start', () => {
  const html = `<head>
    <link rel="icon" type="image/x-icon" href="./favicon.ico" />
    <link rel="manifest" href="/manifest.json" />
    <script type="module" crossorigin src="./assets/index-a.js"></script>
    <link rel="modulepreload" crossorigin href="./assets/chunk-b.js">
    <link rel="stylesheet" crossorigin href="./assets/index-c.css">
  </head>`;

  expect(parseClientEntry(html, BASE)).toEqual({
    baseUrl: BASE,
    scripts: [`${BASE}assets/index-a.js`],
    preloads: [`${BASE}assets/chunk-b.js`],
    styles: [`${BASE}assets/index-c.css`]
  });
});

test('without a script there is no interface to start', () => {
  expect(parseClientEntry('<html><body></body></html>', BASE)).toBeNull();
});
