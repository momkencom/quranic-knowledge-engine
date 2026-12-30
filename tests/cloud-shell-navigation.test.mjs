import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(
  new URL('../apps/web/src/components/layout/cloud-shell.tsx', import.meta.url),
  'utf8'
);

test('CloudShell keeps the header visible at mobile and desktop breakpoints', () => {
  const header = source.match(/<header className="([^"]+)">/);
  assert.ok(header, 'CloudShell should render its shared header');
  assert.match(header[1], /flex/, 'header should use a visible flex layout');
  assert.doesNotMatch(header[1], /hidden/, 'header must not be hidden on mobile');
});

test('CloudShell removes the fixed mobile bottom navigation and its reserved space', () => {
  assert.doesNotMatch(source, /MobileTabBar|mobile-tab-bar/);
  assert.doesNotMatch(source, /pb-\[calc\(3\.5rem\+env\(safe-area-inset-bottom/);
});
