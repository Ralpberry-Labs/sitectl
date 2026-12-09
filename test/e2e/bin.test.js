// Spawns the real binary: startup speed, pipes, exit codes, stdin/stdout behaviour.
import { TMP_HOME, startServer, json } from '../helpers.js';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, spawn } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'sitectl.js');
const env = { ...process.env, SITECTL_HOME: TMP_HOME, SITECTL_CACHE: '0', NO_COLOR: '1' };
const sh = (...args) => spawnSync(process.execPath, [BIN, ...args], { env, encoding: 'utf8' });

let srv;
before(async () => { srv = await startServer({ 'GET /big': (req, res) => json(res, Array.from({ length: 5000 }, (_, i) => ({ i, s: 'x'.repeat(50) }))) }); });
after(() => srv.close());

describe('binary', () => {
  test('--version is fast (median of 5 under 150 ms)', () => {
    const times = [];
    for (let i = 0; i < 5; i++) { const t0 = performance.now(); const r = sh('--version'); times.push(performance.now() - t0); assert.equal(r.status, 0); }
    times.sort((a, b) => a - b);
    assert.ok(times[2] < 150, `median ${times[2].toFixed(0)} ms`);
  });
  test('help exits 0', () => assert.match(sh('help').stdout, /USAGE/));
  test('usage errors exit 64 with message on stderr', () => { const r = sh('nosuchsite', 'x'); assert.equal(r.status, 64); assert.match(r.stderr, /Unknown command or site/); });
  test('piped output is JSON', async () => {
    // async spawn: a sync spawn would block this process's test server
    const child = spawn(process.execPath, [BIN, 'get', `${srv.base}/big`, '--path', '*.i'], { env });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    assert.equal(await new Promise((r) => child.on('close', r)), 0);
    assert.equal(JSON.parse(out).length, 5000);
  });
  test('closed pipe does not crash (EPIPE)', async () => {
    const child = spawn(process.execPath, [BIN, 'get', `${srv.base}/big`, '-f', 'jsonl'], { env });
    child.stdout.once('data', () => child.stdout.destroy());
    const code = await new Promise((r) => child.on('close', r));
    assert.ok(code === 0 || code === null, `exit ${code}`);
  });
  test('--agent errors are JSON on stdout', () => {
    const r = sh('--agent', 'get', 'http://127.0.0.1:1/', '--retries', '0');
    assert.notEqual(r.status, 0);
    assert.equal(JSON.parse(r.stdout).ok, false);
  });
  test('completion script', () => assert.match(sh('completion', 'zsh').stdout, /compdef/));
  test('doctor runs', () => { const r = sh('doctor', '-f', 'json'); assert.ok(JSON.parse(r.stdout).some((c) => c.check === 'adapters')); });
});
