import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(path, 'utf8');

test('reviewer setup proxy uses the web auth store instead of the unrelated Nest API', () => {
  const route = read('apps/web/src/app/api/reviewer/setup/route.ts');
  assert.match(route, /claimInitialAdmin/);
  assert.match(route, /needsInitialSetup/);
  assert.match(route, /setSessionCookie/);
  assert.match(route, /verifySameOriginMutation/);
  assert.doesNotMatch(route, /QKE_API_INTERNAL_URL/);
  assert.doesNotMatch(route, /fetch\(/);
});

test('reviewer login and session verification use the same web auth store', () => {
  const login = read('apps/web/src/app/api/reviewer/login/route.ts');
  const me = read('apps/web/src/app/api/reviewer/me/route.ts');
  assert.match(login, /loginReviewer/);
  assert.match(login, /setSessionCookie/);
  assert.match(login, /verifySameOriginMutation/);
  assert.doesNotMatch(login, /QKE_API_INTERNAL_URL/);
  assert.doesNotMatch(login, /fetch\(/);
  assert.match(me, /authenticateSessionToken/);
  assert.doesNotMatch(me, /QKE_API_INTERNAL_URL/);
  assert.doesNotMatch(me, /fetch\(/);
});

test('direct initial setup endpoint rejects cross-origin mutations', () => {
  const route = read('apps/web/src/app/v1/auth/setup/route.ts');
  assert.match(route, /verifySameOriginMutation/);
  assert.match(route, /status:\s*403/);
});
