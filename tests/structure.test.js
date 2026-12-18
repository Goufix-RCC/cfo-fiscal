import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { Script } from 'node:vm';

test('os carregadores contêm apenas o script da sua origem de assets', async () => {
  for (const [path, source] of [
    ['../public/index.html', '/assets/app.js'],
    ['../forum/index.html', 'https://cfo-fiscal.alifer.workers.dev/assets/app.js'],
    ['../forum/index.txt', 'https://cfo-fiscal.alifer.workers.dev/assets/app.js'],
  ]) {
    const html = await readFile(new URL(path, import.meta.url), 'utf8');
    const body = html.match(/<body>\s*([\s\S]*?)\s*<\/body>/)?.[1];
    assert.equal(body, `<script src="${source}"></script>`);
    assert.doesNotMatch(html, /<(?:style|link|iframe)\b/i);
  }
});

test('o build gera somente os bundles JS clássico e CSS, não vazios', async () => {
  const assets = new URL('../public/assets/', import.meta.url);
  assert.deepEqual((await readdir(assets)).sort(), ['app.js', 'styles.css']);
  const script = await readFile(new URL('app.js', assets), 'utf8');
  assert.ok(script.trim());
  assert.doesNotThrow(() => new Script(script));
  assert.ok((await readFile(new URL('styles.css', assets), 'utf8')).trim());
});
