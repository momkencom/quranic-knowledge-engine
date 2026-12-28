import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ENTRYPOINT = path.resolve('docker/entrypoint.sh');

function runEntrypoint(databaseDriver) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qke-entrypoint-'));
  const bin = path.join(root, 'bin');
  const resources = path.join(root, 'resources');
  const standalone = path.join(root, 'apps', 'web', '.next', 'standalone');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(resources, { recursive: true });
  fs.mkdirSync(standalone, { recursive: true });
  fs.writeFileSync(path.join(resources, 'qul-bundle.zip'), 'test bundle');
  fs.writeFileSync(path.join(standalone, 'server.js'), '');
  const callsFile = path.join(root, 'node-calls.txt');
  const fakeNode = path.join(bin, 'node');
  fs.writeFileSync(fakeNode, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$QKE_NODE_CALLS"\n');
  fs.chmodSync(fakeNode, 0o755);

  const result = spawnSync('sh', [ENTRYPOINT, 'web'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: bin + path.delimiter + process.env.PATH,
      QKE_APP_ROOT: root,
      QKE_NODE_CALLS: callsFile,
      DATABASE_DRIVER: databaseDriver,
      MIGRATE_ON_BOOT: 'false',
      SEED_HAFS_SMART_ON_BOOT: 'false',
      SEED_QUL_ON_BOOT: 'true'
    }
  });

  const calls = fs.existsSync(callsFile) ? fs.readFileSync(callsFile, 'utf8') : '';
  fs.rmSync(root, { recursive: true, force: true });
  return { result, calls };
}

test('web entrypoint uses the SQLite-compatible QUL merger for SQLite', () => {
  const { result, calls } = runEntrypoint('sqlite');
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(calls, /merge-qul-to-midad\.mjs/);
  assert.doesNotMatch(calls, /seed-qul\.mjs/);
});

test('web entrypoint retains the PostgreSQL QUL seeder for PostgreSQL', () => {
  const { result, calls } = runEntrypoint('postgres');
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(calls, /seed-qul\.mjs/);
  assert.doesNotMatch(calls, /merge-qul-to-midad\.mjs/);
});
