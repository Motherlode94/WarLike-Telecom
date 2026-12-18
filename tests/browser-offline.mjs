// L'application installée doit s'ouvrir sans réseau : on coupe réellement le serveur, puis on recharge.
// Lancement : node tests/browser-offline.mjs  (PW_CHANNEL=chrome pour utiliser un Chrome déjà installé)
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json'};
const policy = readFileSync(new URL('../_headers', import.meta.url), 'utf8').match(/Content-Security-Policy: (.+)/)[1];
const server = createServer(async (req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(root, path === '/' ? 'index.html' : path));
    // Pages are served with the security policy of _headers, as on the real site: a violation breaks this test.
    const type = types[extname(path)] || 'text/html';
    res.writeHead(200, type === 'text/html' ? {'content-type': type, 'content-security-policy': policy} : {'content-type': type}).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;

const browser = await chromium.launch({headless: true, channel: process.env.PW_CHANNEL || undefined});
try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let apiCalls = 0;
  await page.route('**/api/**', route => { apiCalls++; return route.fulfill({status: 401, json: {error: 'Connexion nécessaire'}}); });

  // Première visite en ligne : le service worker s'installe et garde la coque en secours.
  await page.goto(base + '/');
  await page.locator('#login').waitFor({state: 'visible'});
  assert.equal(await page.locator('#offlineBanner').isVisible(), false);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(async () => {
    const cache = await caches.open('warlike-telecom-shell-v1');
    return navigator.serviceWorker.controller && await cache.match('/') && await cache.match('/app.js') && await cache.match('/lib/dial.js');
  });
  assert.equal(await page.evaluate(async () => (await caches.keys()).length), 1);
  assert.equal(await page.evaluate(async () => (await (await caches.open('warlike-telecom-shell-v1')).keys()).some(r => new URL(r.url).pathname.startsWith('/api/'))), false, 'API responses are never cached');

  // Plus de serveur du tout, navigateur hors ligne : l'application s'ouvre quand même.
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await context.setOffline(true);
  await page.reload();
  await page.locator('#login').waitFor({state: 'visible'});
  assert.equal(await page.locator('#offlineBanner').isVisible(), true);
  assert.equal(await page.locator('#pad button').count(), 12);
  assert.equal(await page.locator('#identity').innerText(), 'Non connecté');

  // Les contacts de l'appareil restent utilisables hors ligne.
  await page.locator('#nav [data-page=contacts]').click();
  await page.locator('#contacts details').filter({hasText: 'Ajouter un contact local'}).locator('summary').click();
  await page.locator('#contactForm [name=name]').fill('Maison');
  await page.locator('#contactForm [name=number]').fill('700000009');
  await page.locator('#contactForm button').click();
  await page.locator('#contactList li').filter({hasText: 'Maison'}).getByRole('button', {name: 'Appeler'}).click();
  assert.equal(await page.locator('#number').inputValue(), 'WL-700000009');

  // Retour du réseau : le bandeau disparaît et la session est revérifiée aussitôt.
  const before = apiCalls;
  await context.setOffline(false);
  await page.locator('#offlineBanner').waitFor({state: 'hidden'});
  await page.waitForTimeout(500);
  assert.ok(apiCalls > before, 'the session is checked again when the network returns');
  assert.deepEqual(errors, []);
  console.log('PASS: Telecom opens offline from the service worker cache and recovers when the network returns');
} finally {
  await browser.close();
  if (server.listening) server.close();
}
