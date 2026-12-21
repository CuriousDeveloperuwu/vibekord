import { expect, test } from 'bun:test';
import { serverRefreshUrl } from '../refresh-url';

test('refresh changes the document URL without changing origin, path, auth query or hash', () => {
  const result = new URL(
    serverRefreshUrl('https://voice.example:4991/?login=abc#channel', 123)
  );
  expect(result.origin).toBe('https://voice.example:4991');
  expect(result.pathname).toBe('/');
  expect(result.searchParams.get('login')).toBe('abc');
  expect(result.searchParams.get('_vibekord_refresh')).toBe('123');
  expect(result.hash).toBe('#channel');
});

test('successive refreshes replace the old cache buster instead of accumulating parameters', () => {
  const first = serverRefreshUrl('https://voice.example/', 123);
  const second = new URL(serverRefreshUrl(first, 456));
  expect(second.searchParams.getAll('_vibekord_refresh')).toEqual(['456']);
});
