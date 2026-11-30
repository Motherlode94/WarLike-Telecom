import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const js = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(x => x[1]);

test('every element id is unique', () => {
  assert.equal(new Set(ids).size, ids.length);
});

test('every element used by app.js exists in index.html', () => {
  const used = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map(x => x[1]));
  assert.ok(used.size > 40, 'app.js should reference the interface');
  for (const id of used) assert.ok(ids.includes(id), 'missing element #' + id);
});

test('every tab points to an existing section', () => {
  const pages = [...html.matchAll(/data-page="([^"]+)"/g)].map(x => x[1]);
  assert.deepEqual(pages, ['dial', 'recents', 'messages', 'contacts', 'line']);
  for (const page of pages) assert.ok(ids.includes(page), 'missing section #' + page);
});

test('manifest is valid and its icon exists', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  for (const icon of manifest.icons) assert.ok(readFileSync(new URL('..' + icon.src, import.meta.url)).length > 100);
});
