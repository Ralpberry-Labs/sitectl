import '../helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generate } from '../../scripts/gen-docs.js';

const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs');

test('docs/sites.md and docs/catalog.json are up to date (run `npm run docs`)', async () => {
  const { md, json } = await generate();
  assert.equal(readFileSync(join(DOCS, 'sites.md'), 'utf8'), md);
  assert.equal(readFileSync(join(DOCS, 'catalog.json'), 'utf8'), json);
});

test('every library export has a type declaration', async () => {
  const lib = await import('../../src/index.js');
  const dts = readFileSync(join(DOCS, '..', 'types', 'index.d.ts'), 'utf8');
  const missing = Object.keys(lib).filter((k) => !/Error$|^EXIT$|^toSitectlError$|^Page$|^parseExpression$|^renderOutput$|^FORMATS$|^discover$|^normalizeAdapter$/.test(k) && !new RegExp(`\\b${k}\\b`).test(dts));
  assert.deepEqual(missing, []);
});
