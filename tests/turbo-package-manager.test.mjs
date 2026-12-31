import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('root package declares the package manager required by Turbo workspace resolution', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.match(pkg.packageManager ?? '', /^npm@\d+\.\d+\.\d+$/, 'packageManager must pin the npm version used by CI');
});
