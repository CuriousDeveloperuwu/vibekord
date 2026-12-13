import { test } from 'bun:test';
import assert from 'node:assert/strict';
import { isCurrentMainFrame, isTrustedShellUrl } from '../sender-trust';

test('requires the current main frame identity, not a matching URL', () => {
  const mainFrame = { url: 'https://server.example/' };
  assert.equal(isCurrentMainFrame(mainFrame, mainFrame), true);
  assert.equal(isCurrentMainFrame({ ...mainFrame }, mainFrame), false);
  assert.equal(isCurrentMainFrame(null, mainFrame), false);
  assert.equal(isCurrentMainFrame(undefined, undefined), false);
});

test('recognizes the packaged shell without treating opaque origins as equal', () => {
  const shell = 'sharkord-shell://app/0.1.0/index.html';
  assert.equal(isTrustedShellUrl(shell, `${shell}#settings`), true);
  assert.equal(
    isTrustedShellUrl(shell, 'sharkord-shell://other/index.html'),
    false
  );
  assert.equal(isTrustedShellUrl(shell, 'file:///tmp/index.html'), false);
  assert.equal(isTrustedShellUrl(shell, 'about:blank'), false);
  assert.equal(isTrustedShellUrl(shell, 'https://app/index.html'), false);
});

test('restricts development shell IPC to the configured origin', () => {
  const shell = 'http://localhost:5173/';
  assert.equal(isTrustedShellUrl(shell, `${shell}settings`), true);
  for (const value of [
    'http://localhost:5174/',
    'https://localhost:5173/',
    'http://localhost.example:5173/',
    'http://user:password@localhost:5173/',
    'not a URL'
  ]) {
    assert.equal(isTrustedShellUrl(shell, value), false);
  }
  assert.equal(
    isTrustedShellUrl('file:///tmp/shell.html', 'file:///tmp/shell.html'),
    false
  );
});
