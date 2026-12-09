// Every built-in adapter case in test/fixtures/replay/<site>/cases.json runs offline
// against recorded HTTP responses, so adapters are tested deterministically in CI.
import { fakeIO } from '../helpers.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../src/cli.js';
import { loadAll } from '../../src/core/registry.js';
import { lintAdapter } from '../../src/commands/adapter.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'replay');
const sites = existsSync(ROOT) ? readdirSync(ROOT).filter((s) => existsSync(join(ROOT, s, 'cases.json'))) : [];

for (const site of sites) {
  describe(`replay: ${site}`, () => {
    const cases = JSON.parse(readFileSync(join(ROOT, site, 'cases.json'), 'utf8'));
    for (const c of cases) {
      test(c.argv.join(' '), async () => {
        const f = fakeIO();
        const code = await main([...c.argv, '--replay', join(ROOT, site, 'http'), '-f', 'json', '--no-cache'], f.io);
        assert.equal(code, 0, f.stderr || f.stdout);
        const data = f.json();
        const rows = Array.isArray(data) ? data : [data];
        assert.ok(rows.length >= (c.minRows ?? 1), `expected >= ${c.minRows} rows, got ${rows.length}`);
        for (const col of c.columns ?? []) {
          assert.ok(rows.some((r) => r[col] !== undefined && r[col] !== null && r[col] !== ''), `column "${col}" is always empty`);
        }
      });
    }
  });
}

describe('built-in adapter catalogue', async () => {
  const { adapters, errors } = await loadAll({ userDir: '/nonexistent', pluginDir: '/nonexistent' });
  test('all adapters load', () => assert.deepEqual(errors, []));
  test('at least 20 sites', () => assert.ok(adapters.length >= 20, `${adapters.length}`));
  for (const a of adapters) {
    test(`${a.site}: lint clean, examples + descriptions`, () => {
      assert.deepEqual(lintAdapter(a), []);
      for (const c of Object.values(a.commands)) {
        assert.ok(c.description, `${a.site} ${c.name} description`);
        assert.ok(c.examples?.length || !c.args.some((x) => x.required), `${a.site} ${c.name} needs examples`);
      }
    });
  }
  test('most sites have replay fixtures', () => {
    const missing = adapters.map((a) => a.site).filter((s) => !sites.includes(s));
    assert.ok(missing.length <= 3, `no fixtures for: ${missing.join(', ')}`);
  });
});
