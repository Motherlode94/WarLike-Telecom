// Parcours complet dans un vrai navigateur, avec l'API Networks simulée.
// Lancement : node tests/browser-smoke.mjs  (PW_CHANNEL=chrome pour utiliser un Chrome déjà installé)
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

const own = 'WL-700000001', bob = 'WL-700000002';
const api = {
  session: false, expired: false, callsDown: 0, inviteDelay: 0,
  calls: [], requests: [],
  history: [{direction: 'incoming', number: bob, state: 'missed', created_at: Date.now() - 3600000}],
  messages: [
    {id: 'm1', sender: bob, recipient: own, body: 'Salut, tu es là ?', created_at: Date.now() - 60000, read_at: null},
    {id: 'm0', sender: own, recipient: bob, body: 'Bonjour Bob', created_at: Date.now() - 120000, read_at: Date.now() - 100000},
  ],
};
async function handle(path, body) {
  api.requests.push({path, body});
  if (path === 'login') { api.session = body.username === 'alice' && body.password === 'qa-password'; return api.session ? [200, {ok: true}] : [401, {error: 'Identifiants invalides'}]; }
  if (!api.session || api.expired) return [401, {error: 'Connexion nécessaire'}];
  if (path === 'me') return [200, {user: {name: 'Alice'}, line: {number: own}}];
  if (path === 'logout') { api.session = false; return [200, {ok: true}]; }
  if (path === 'calls') return api.callsDown-- > 0 ? [503, {error: 'Networks indisponible'}] : [200, {calls: api.calls}];
  if (path === 'messages') return [200, {messages: api.messages}];
  if (path === 'read-message') { api.messages.find(m => m.id === body.id).read_at = Date.now(); return [200, {ok: true}]; }
  if (path === 'send-message') { api.messages.push({id: 'm' + api.messages.length, sender: own, recipient: body.number, body: body.text, created_at: Date.now(), read_at: null}); return [201, {ok: true}]; }
  if (path === 'ice') return [200, {mode: 'stun', iceServers: []}];
  if (path === 'invite') {
    await new Promise(resolve => setTimeout(resolve, api.inviteDelay));
    api.calls = [{id: 'out1', caller: own, callee: body.number, state: 'ringing', offer: body.offer}];
    return [201, {id: 'out1'}];
  }
  if (path === 'call-action') { api.calls = api.calls.filter(c => c.id !== body.id); return [200, {ok: true}]; }
  if (path === 'call-history') return [200, {calls: api.history}];
  if (path === 'contacts') return [200, {contacts: [{name: 'Bob', number: bob, favorite: 1, blocked: 0}]}];
  return [404, {error: 'Route inconnue'}];
}

const browser = await chromium.launch({
  headless: true,
  channel: process.env.PW_CHANNEL || undefined,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});
try {
  const context = await browser.newContext({viewport: {width: 390, height: 844}});
  await context.grantPermissions(['microphone'], {origin: base});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const [status, json] = await handle(new URL(request.url()).pathname.slice(5), request.postDataJSON());
    await route.fulfill({status, json});
  });
  const posted = path => api.requests.filter(r => r.path === path);

  // Visiteur non connecté : écran de connexion, sans message d'erreur parasite.
  await page.goto(base + '/');
  await page.locator('#login').waitFor({state: 'visible'});
  assert.equal(await page.locator('#authStatus').innerText(), '');
  assert.equal(await page.locator('#call').isDisabled(), true);

  // Mauvais mot de passe puis connexion.
  await page.locator('[name=username]').fill('alice');
  await page.locator('[name=password]').fill('wrong');
  await page.locator('#login button').click();
  await page.getByText('Identifiants invalides', {exact: true}).waitFor();
  await page.locator('[name=username]').fill('alice');
  await page.locator('[name=password]').fill('qa-password');
  await page.locator('#login button').click();
  await page.locator('#auth').waitFor({state: 'hidden'});
  assert.equal(await page.locator('#identity').innerText(), 'Alice');
  assert.match(await page.locator('#lineSummary').innerText(), /WL-700000001/);

  // Clavier : les favoris sont proposés, et une ligne WarLike se compose avec les seuls chiffres du pavé.
  await page.locator('#suggestions li').filter({hasText: '★ Bob'}).waitFor();
  for (const key of '70000') await page.locator('#pad button').filter({hasText: key}).click();
  assert.equal(await page.locator('#number').inputValue(), '70000');
  assert.equal(await page.locator('#suggestions li').count(), 1, 'contacts matching the typed digits are suggested');
  assert.equal(await page.locator('#dialHint').innerText(), '', 'an incomplete number is not announced as a destination');
  await page.locator('#suggestions button').click();
  assert.equal(await page.locator('#number').inputValue(), bob);
  assert.equal(await page.locator('#dialHint').innerText(), 'Ligne WarLike Bob (' + bob + ')');
  await page.locator('#number').fill('+33 1 23 45 67 89');
  assert.match(await page.locator('#dialHint').innerText(), /^Numéro public \+33123456789 — aucun opérateur/);
  await page.locator('#number').fill('');
  await page.locator('#suggestions li').filter({hasText: '★ Bob'}).waitFor();

  // Le compteur de non-lus apparaît sans ouvrir l'onglet Messages.
  await page.locator('#unreadBadge').waitFor({state: 'visible'});
  assert.equal(await page.locator('#unreadBadge').innerText(), '1');

  // Fil de conversation : ouverture, lecture automatique, envoi.
  await page.locator('#nav [data-page=messages]').click();
  // Recherche dans les messages : par mot, par nom de contact, puis sans résultat.
  await page.locator('#threadSearch').fill('bonjour');
  assert.match(await page.locator('#threads li .preview').innerText(), /^Vous : Bonjour Bob$/);
  await page.locator('#threadSearch').fill('introuvable');
  await page.locator('#threads').getByText('Aucun message ne correspond à cette recherche.').waitFor();
  await page.locator('#threadSearch').fill('0002');
  assert.match(await page.locator('#threads li .preview').innerText(), /Salut, tu es là/);
  await page.locator('#threads li').filter({hasText: bob}).locator('button').click();
  assert.deepEqual(await page.locator('#messageList .bubble p').allInnerTexts(), ['Bonjour Bob', 'Salut, tu es là ?']);
  await page.locator('#unreadBadge').waitFor({state: 'hidden'});
  assert.deepEqual(posted('read-message').map(r => r.body.id), ['m1']);
  await page.locator('#smsText').fill('Oui, je t’appelle');
  await page.locator('#smsText').press('Enter');
  await page.locator('#messageList .bubble.out').filter({hasText: 'Oui, je t’appelle'}).waitFor();
  assert.deepEqual(posted('send-message').at(-1).body, {number: bob, text: 'Oui, je t’appelle'});

  // Appel entrant : visible depuis n'importe quel onglet, et le clic n'est jamais perdu.
  api.calls = [{id: 'in1', caller: bob, callee: own, state: 'ringing', offer: 'v=0'}];
  await page.locator('#callBar').getByText('Appel entrant · Bob (' + bob + ')').waitFor();   // le nom vient des contacts synchronisés
  assert.equal(await page.locator('#messages').isVisible(), true);
  await page.locator('#callBar').getByRole('button', {name: 'Refuser'}).click();
  await page.locator('#callBar').waitFor({state: 'hidden'});
  assert.deepEqual(posted('call-action').at(-1).body, {id: 'in1', action: 'decline'});

  // Appel manqué : il sonne puis s'arrête sans réponse ; un badge apparaît sur Récents jusqu'à sa consultation.
  assert.equal(await page.locator('#missedBadge').isVisible(), false, 'older missed calls are not counted as new');
  api.calls = [{id: 'in2', caller: bob, callee: own, state: 'ringing', offer: 'v=0'}];
  await page.locator('#activeCalls').getByText('Appel entrant').waitFor();
  api.history.unshift({direction: 'incoming', number: bob, state: 'missed', created_at: Date.now()});
  api.calls = [];
  await page.locator('#missedBadge').waitFor({state: 'visible'});
  assert.equal(await page.locator('#missedBadge').innerText(), '1');

  // Micro refusé par le navigateur : une explication utile, pas le message brut, et rien ne reste ouvert.
  await page.evaluate(() => {
    const media = navigator.mediaDevices;
    media.realGetUserMedia = media.getUserMedia.bind(media);
    media.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
  });
  await page.locator('#nav [data-page=dial]').click();
  await page.locator('#number').fill('700000002');
  await page.locator('#call').click();
  await page.locator('#dialStatus').getByText(/^Accès au micro refusé/).waitFor();
  assert.equal(await page.locator('#callBar').isVisible(), false);
  assert.equal(posted('invite').length, 0);
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = navigator.mediaDevices.realGetUserMedia; });
  await page.locator('#nav [data-page=messages]').click();

  // Appel sortant depuis le fil : une réponse de veille déjà en vol ne raccroche pas l'appel.
  api.inviteDelay = 3200;
  await page.locator('#threadCall').click();
  assert.equal(await page.locator('#number').inputValue(), bob);
  await page.locator('#number').fill('700 000 002');   // chiffres seuls, comme au pavé
  await page.locator('#number').press('Enter');
  await page.locator('#dialStatus').getByText('Invitation envoyée').waitFor({timeout: 20000});
  await page.locator('#callBar').getByText('Appel sortant · Bob (' + bob + ') — sonnerie').waitFor();
  assert.equal(posted('invite').at(-1).body.number, bob);
  await page.waitForTimeout(3000);
  assert.equal(await page.locator('#callBar').isVisible(), true);
  assert.equal(await page.locator('#mute').isDisabled(), false);

  // Réglages audio : les micros sont listés une fois l'accès accordé ; en changer en cours d'appel ne coupe rien.
  await page.locator('#nav [data-page=line]').click();
  await page.waitForFunction(() => document.querySelector('#micDevice').options.length > 1);
  const secondMic = await page.locator('#micDevice option').nth(1).getAttribute('value');
  await page.locator('#micDevice').selectOption(secondMic);
  await page.waitForFunction(id => localStorage.getItem('warlike.telecom.mic') === id, secondMic);
  await page.waitForTimeout(800);
  assert.equal(await page.locator('#audioStatus').innerText(), '');
  assert.equal(await page.locator('#mute').isDisabled(), false, 'the call survives a microphone change');

  // Deux échecs réseau passagers : l'appel reste en place.
  api.callsDown = 2;
  await page.waitForTimeout(6000);
  assert.equal(await page.locator('#mute').isDisabled(), false, 'call must survive transient polling errors');
  await page.locator('#callBar').getByRole('button', {name: 'Raccrocher'}).click();
  await page.locator('#callBar').waitFor({state: 'hidden'});
  assert.equal(await page.locator('#mute').isDisabled(), true);

  // Récents et contacts synchronisés.
  await page.locator('#nav [data-page=recents]').click();
  await page.locator('#historyList li').filter({hasText: 'manqué'}).first().waitFor();
  assert.match(await page.locator('#historyList li').first().innerText(), /Bob \(WL-700000002\)/);
  await page.locator('#missedBadge').waitFor({state: 'hidden'});
  await page.locator('#nav [data-page=contacts]').click();
  await page.locator('#sharedContactList li').filter({hasText: '★ Bob'}).getByRole('button', {name: 'Appeler'}).click();
  assert.equal(await page.locator('#dial').isVisible(), true);
  assert.equal(await page.locator('#number').inputValue(), bob);

  // Session expirée : retour à la connexion avec une explication.
  api.expired = true;
  await page.getByText('Session expirée. Reconnectez-vous.', {exact: true}).waitFor({timeout: 10000});
  assert.equal(await page.locator('#identity').innerText(), 'Non connecté');
  assert.equal(await page.locator('#unreadBadge').isVisible(), false);

  assert.deepEqual(errors, []);
  console.log('PASS: Telecom login, threads, contact names, incoming, missed and outgoing calls, transient failures, session expiry');
} finally {
  await browser.close();
  server.close();
}
