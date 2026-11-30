import {formatStats} from './lib/rtc-stats.js';
import {classify} from './lib/dial.js';
import {callStateLabel, connectionLabel, formatDuration, callsSignature, mediaErrorMessage} from './lib/labels.js';
import {groupThreads, messagesSignature, searchThreads} from './lib/messages.js';

const $ = id => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const button = (label, onclick, className) => {
  const b = el('button', label, className);
  b.type = 'button';
  b.onclick = onclick;
  return b;
};
const say = text => { $('dialStatus').textContent = text; };

/** Réglages de l'appareil (sonnerie, vibration) : conservés d'une visite à l'autre. */
const prefs = {
  get(key) { try { return localStorage.getItem('warlike.telecom.' + key) === '1'; } catch { return false; } },
  set(key, on) { try { localStorage.setItem('warlike.telecom.' + key, on ? '1' : '0'); } catch {} },
};

/** Nom d'un contact (synchronisé d'abord, puis local) pour un numéro ; null s'il est inconnu. */
function nameOf(number) {
  return sharedList.find(c => c.number === number)?.name || contacts.find(c => c.number === number)?.name || null;
}
/** Comme sur un téléphone : le nom quand on le connaît, toujours accompagné du numéro. */
function who(number) {
  const name = nameOf(number);
  return name ? name + ' (' + number + ')' : number;
}
/** Les noms viennent de changer : les écrans qui les affichent sont redessinés. */
let namesSig = '';
function namesChanged() {
  const sig = JSON.stringify([sharedList.map(c => [c.number, c.name]), contacts]);
  if (sig === namesSig) return;
  namesSig = sig;
  callsSig = '';
  renderMessages();
  renderSuggestions();
  $('contactNumbers').replaceChildren(...knownContacts().filter(c => classify(c.number)?.kind === 'internal').map(c => {
    const option = el('option');
    option.value = c.number;
    option.label = c.name;
    return option;
  }));
}

/* ---------- Session ---------- */

let online = false, ownLine = '';
const resetHooks = [];   // chaque module y range son propre nettoyage de session

async function account(path, body) {
  const r = await fetch('/api/' + path, {
    cache: 'no-store',
    ...(body ? {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body)} : {}),
  });
  let d;
  try { d = await r.json(); } catch { d = null; }
  if (!r.ok || !d) {
    const err = Error(d?.error || 'Service indisponible');
    err.status = r.status;
    throw err;
  }
  return d;
}

function resetAccount() {
  online = false;
  ownLine = '';
  for (const hook of resetHooks) hook();
  $('identity').textContent = 'Non connecté';
  $('myLine').textContent = 'Non connectée';
  $('auth').hidden = false;
  $('logout').hidden = true;
  $('linePolicy').textContent = 'Connectez-vous pour utiliser votre ligne.';
  $('lineSummary').textContent = 'Aucune ligne connectée — connectez-vous pour appeler.';
  $('call').disabled = true;
  $('sms').querySelector('button').disabled = true;
}

/** Une réponse 401 pendant l'utilisation signifie que la session a expiré : on revient à l'écran de connexion. */
function sessionLost(err) {
  if (err?.status !== 401 || !online) return false;
  resetAccount();
  $('authStatus').textContent = 'Session expirée. Reconnectez-vous.';
  return true;
}

async function refreshAccount() {
  const d = await account('me');
  if (!d.user) { resetAccount(); return false; }
  online = true;
  ownLine = d.line?.number || '';
  $('identity').textContent = d.user.name;
  $('myLine').textContent = ownLine || 'Aucune ligne attribuée';
  $('auth').hidden = true;
  $('logout').hidden = false;
  $('linePolicy').textContent = d.line ? 'Ligne active. Permissions appliquées par Networks.' : 'Demandez une ligne à votre administrateur.';
  $('lineSummary').textContent = d.line ? 'Ligne ' + ownLine + ' — appels et messages entre lignes WarLike.' : 'Aucune ligne attribuée — demandez-en une à votre administrateur.';
  $('call').disabled = !d.line;
  $('sms').querySelector('button').disabled = !d.line;
  void poll();
  void loadMessages();
  void loadSharedContacts();
  void loadCallHistory();
  return true;
}

$('login').onsubmit = async e => {
  e.preventDefault();
  const form = e.currentTarget, submit = form.querySelector('button');
  submit.disabled = true;
  try {
    await account('login', Object.fromEntries(new FormData(form)));
    form.reset();
    $('authStatus').textContent = await refreshAccount() ? 'Connecté' : 'Connexion non confirmée.';
  } catch (err) {
    resetAccount();
    $('authStatus').textContent = err.message;
  } finally {
    submit.disabled = false;
  }
};

$('logout').onclick = async () => {
  try {
    await account('logout', {});
    resetAccount();
    $('authStatus').textContent = 'Déconnecté';
  } catch (err) {
    if (!sessionLost(err)) $('linePolicy').textContent = err.message;
  }
};

/* ---------- Navigation ---------- */

const pageHooks = {};
function showPage(name) {
  for (const b of $('nav').querySelectorAll('button')) {
    const active = b.dataset.page === name;
    $(b.dataset.page).hidden = !active;
    b.setAttribute('aria-pressed', String(active));
  }
  pageHooks[name]?.();
}
for (const b of $('nav').querySelectorAll('button')) b.onclick = () => showPage(b.dataset.page);

/* ---------- Clavier ---------- */

const press = key => () => {
  if ($('number').value.length < 24) $('number').value += key;
  renderSuggestions();
};
for (const key of '123456789*0#') $('pad').append(button(key, press(key)));
$('plus').onclick = press('+');
$('erase').onclick = () => { $('number').value = $('number').value.slice(0, -1); renderSuggestions(); };
$('number').addEventListener('input', renderSuggestions);

/** Contacts connus sans doublon : synchronisés (hors bloqués) puis locaux. */
function knownContacts() {
  const seen = new Set(), list = [];
  for (const c of [...sharedList.filter(c => !c.blocked), ...contacts]) {
    if (seen.has(c.number)) continue;
    seen.add(c.number);
    list.push(c);
  }
  return list;
}
/** Sous le numéro : les favoris tant que le champ est vide, puis les contacts qui correspondent à la saisie. */
function renderSuggestions() {
  // Ce que le téléphone a compris de la saisie, avant même d'appuyer sur Appeler.
  const destination = classify($('number').value);
  $('dialHint').textContent = !destination ? ''
    : destination.kind === 'internal' ? 'Ligne WarLike ' + who(destination.number)
    : 'Numéro public ' + destination.number + ' — aucun opérateur configuré, appel impossible.';
  const typed = $('number').value.trim().toLocaleLowerCase(), digits = typed.replace(/[^0-9]/g, '');
  const matches = knownContacts().filter(c => typed
    ? c.name.toLocaleLowerCase().includes(typed) || (digits.length >= 2 && c.number.replace(/[^0-9]/g, '').includes(digits))
    : c.favorite).slice(0, 4);
  $('suggestions').hidden = !matches.length;
  $('suggestions').replaceChildren(...matches.map(c => {
    const li = el('li'), pick = button(null, () => { $('number').value = c.number; renderSuggestions(); $('call').focus(); }, 'grow');
    pick.append(el('strong', (c.favorite ? '★ ' : '') + c.name), el('small', c.number));
    li.append(pick);
    return li;
  }));
}
$('number').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); $('call').click(); }
});

function describe(value) {
  const d = classify(value);
  if (!d) return 'Destination invalide. Compose les neuf chiffres d’une ligne WarLike (700000001) ou un numéro international +…';
  return d.kind === 'internal' ? 'Identifiant interne valide.' : 'Format public valide ; opérateur non configuré : aucun appel lancé.';
}
function compose(number) {
  $('number').value = number;
  renderSuggestions();
  showPage('dial');
}

/* ---------- Appels WebRTC ---------- */

let pc = null, stream = null, callId = null, busy = false, epoch = 0, connectedAt = 0;
let activeCount = 0, callsSig = '';

function updateCallBar() {
  $('callBar').hidden = !(activeCount || pc);
  $('callMedia').hidden = !pc;   // micro, durée et qualité n'ont de sens qu'une fois l'audio ouvert
}

function close() {
  epoch++;
  pc?.close();
  pc = null;
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  callId = null;
  connectedAt = 0;
  $('remoteAudio').srcObject = null;
  $('mute').disabled = true;
  $('mute').textContent = 'Couper le micro';
  $('callTimer').textContent = '';
  updateCallBar();
}

async function peer() {
  const e = epoch;
  const config = await account('ice', {});
  if (e !== epoch) throw Error('Appel annulé');
  $('networkMode').textContent = config.mode === 'turn' ? 'TURN disponible' : 'STUN uniquement';
  if ($('relayOnly').checked && config.mode !== 'turn') throw Error('TURN non configuré');
  if (!navigator.mediaDevices?.getUserMedia) throw Error('Microphone indisponible dans ce navigateur');
  const s = await openMicrophone();
  if (e !== epoch) { s.getTracks().forEach(t => t.stop()); throw Error('Appel annulé'); }
  stream = s;
  const c = new RTCPeerConnection({iceServers: config.iceServers, iceTransportPolicy: $('relayOnly').checked ? 'relay' : 'all'});
  pc = c;
  s.getTracks().forEach(t => c.addTrack(t, s));
  c.ontrack = ev => {
    if (pc !== c) return;
    $('remoteAudio').srcObject = ev.streams[0] || new MediaStream([ev.track]);
    applySpeaker();
    $('remoteAudio').play().catch(() => say('Utilise le lecteur audio pour écouter.'));
  };
  c.onconnectionstatechange = () => {
    if (pc !== c) return;
    if (c.connectionState === 'connected' && !connectedAt) connectedAt = Date.now();
    say('Audio : ' + connectionLabel(c.connectionState));
  };
  $('mute').disabled = false;
  $('mute').textContent = 'Couper le micro';
  updateCallBar();
  return c;
}

async function gather(c, desc) {
  await c.setLocalDescription(desc);
  if (c.iceGatheringState !== 'complete') await new Promise((resolve, reject) => {
    const t = setTimeout(() => {
      c.removeEventListener('icegatheringstatechange', check);
      reject(Error('Collecte ICE expirée'));
    }, 15000);
    function check() {
      if (c.iceGatheringState !== 'complete') return;
      clearTimeout(t);
      c.removeEventListener('icegatheringstatechange', check);
      resolve();
    }
    c.addEventListener('icegatheringstatechange', check);
    check();
  });
  return c.localDescription.sdp;
}

$('mute').onclick = () => {
  const t = stream?.getAudioTracks()[0];
  if (!t) return;
  t.enabled = !t.enabled;
  $('mute').textContent = t.enabled ? 'Couper le micro' : 'Activer le micro';
};

$('call').onclick = async () => {
  if (busy || !online) return;
  if (pc) { say('Un appel est déjà en cours.'); return; }
  const d = classify($('number').value);
  if (!d || d.kind !== 'internal') { say(describe($('number').value)); return; }
  busy = true;
  say('Préparation de l’appel…');
  try {
    const c = await peer(), offer = await gather(c, await c.createOffer());
    if (pc !== c) throw Error('Appel annulé');
    const x = await account('invite', {number: d.number, offer});
    if (pc !== c) { await account('call-action', {id: x.id, action: 'end'}); return; }
    callId = x.id;
    say('Invitation envoyée');
  } catch (err) {
    close();
    if (!sessionLost(err)) say(err.message);
  } finally {
    busy = false;
  }
  void poll();
};

async function action(c, kind) {
  if (busy) return;
  busy = true;
  try {
    if (kind === 'accept') {
      if (pc) throw Error('Appel déjà actif');
      const conn = await peer();
      await conn.setRemoteDescription({type: 'offer', sdp: c.offer});
      const answer = await gather(conn, await conn.createAnswer());
      if (pc !== conn) throw Error('Appel annulé');
      await account('call-action', {id: c.id, action: kind, answer});
      callId = c.id;
    } else {
      await account('call-action', {id: c.id, action: kind});
      if (callId === c.id) close();
    }
  } catch (err) {
    if (kind === 'accept') close();
    if (!sessionLost(err)) say(err.message);
  } finally {
    busy = false;
  }
  void poll();
}

function renderCalls(calls) {
  activeCount = calls.length;
  updateCallBar();
  const sig = callsSignature(calls);
  if (sig === callsSig) return;   // rien n'a changé : on garde les boutons (et le focus) en place
  callsSig = sig;
  $('incomingNotice').textContent = calls.filter(c => c.callee === ownLine && c.state === 'ringing').map(c => 'Appel entrant : ' + who(c.caller)).join(' · ');
  $('activeCalls').replaceChildren(...calls.map(c => {
    const incoming = c.callee === ownLine;
    const row = el('div', null, 'call-row');
    row.append(el('p', (incoming ? 'Appel entrant · ' + who(c.caller) : 'Appel sortant · ' + who(c.callee)) + ' — ' + callStateLabel(c.state)));
    if (c.state === 'ringing' && incoming) {
      row.append(button('Accepter', () => action(c, 'accept'), 'primary'), button('Refuser', () => action(c, 'decline'), 'danger'));
    } else {
      row.append(button('Raccrocher', () => action(c, 'end'), 'danger'));
    }
    return row;
  }));
}

let polling = false, pollFailures = 0;
async function poll() {
  if (polling || !online) return;
  polling = true;
  // L'appel suivi au départ de la requête : si l'utilisateur lance ou accepte un appel
  // pendant qu'elle est en vol, sa réponse (déjà périmée) ne doit pas le raccrocher.
  const e = epoch, tracked = callId;
  try {
    const {calls} = await account('calls');
    pollFailures = 0;
    if (!online) return;
    const hadCalls = activeCount > 0;
    renderCalls(calls);
    updateCallAlert(calls);
    void notifyIncoming(calls);
    if (hadCalls && !calls.length) void loadCallHistory();   // un appel vient de finir : récents et appels manqués à jour
    if (busy || e !== epoch || callId !== tracked || !callId) return;
    const c = calls.find(x => x.id === callId);
    if (!c) {
      close();
      say('Appel terminé');
    } else if (c.state === 'accepted' && c.caller === ownLine && pc && !pc.remoteDescription) {
      try {
        await pc.setRemoteDescription({type: 'answer', sdp: c.answer});
      } catch {
        close();
        say('Réponse audio invalide : appel terminé.');
      }
    }
  } catch (err) {
    if (sessionLost(err)) return;
    // Une coupure réseau passagère ne doit pas raccrocher : on n'abandonne qu'après plusieurs échecs consécutifs.
    if (++pollFailures >= 4) {
      stopCallAlert();
      if (pc || callId) { close(); say('Connexion au service perdue : appel terminé.'); }
      activeCount = 0;
      callsSig = '';
      $('activeCalls').replaceChildren();
      updateCallBar();
    } else if (!pc) {
      say(err.message);
    }
  } finally {
    polling = false;
  }
}
setInterval(poll, 2500);

setInterval(() => {
  $('callTimer').textContent = connectedAt ? formatDuration(Date.now() - connectedAt) : '';
}, 1000);

let statsBusy = false;
async function sampleStats() {
  if (statsBusy) return;
  const c = pc;
  if (!c || c.connectionState !== 'connected') { $('rtcStats').textContent = 'Qualité : aucune mesure'; return; }
  statsBusy = true;
  try {
    const report = await c.getStats();
    if (pc === c) $('rtcStats').textContent = formatStats(report);
  } catch {
    if (pc === c) $('rtcStats').textContent = 'Mesures indisponibles';
  } finally {
    statsBusy = false;
  }
}
setInterval(sampleStats, 2000);

resetHooks.push(() => {
  close();
  pollFailures = 0;
  activeCount = 0;
  callsSig = '';
  $('activeCalls').replaceChildren();
  $('incomingNotice').textContent = '';
  say('');
  updateCallBar();
});

/* ---------- Messages en fils de conversation ---------- */

let messageEpoch = 0, messageBusy = false, messageSig = null, lastMessageLoad = 0;
let messages = [], openThread = null, markBusy = false, lastUnread = null;
const readSent = new Set();   // accusés de lecture déjà demandés : jamais renvoyés en boucle

function when(at) {
  const d = new Date(at), today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('fr-FR', {hour: '2-digit', minute: '2-digit'}) : d.toLocaleString('fr-FR', {dateStyle: 'short', timeStyle: 'short'});
}

function renderMessages() {
  const threads = groupThreads(messages, ownLine);
  const unread = threads.reduce((n, t) => n + t.unread, 0);
  $('unreadBadge').textContent = unread > 99 ? '99+' : String(unread);
  $('unreadBadge').hidden = !unread;
  if (lastUnread !== null && unread > lastUnread && document.hidden && noticeEnabled && noticeRegistration) {
    noticeRegistration.showNotification('WarLike Telecom', {body: 'Vous avez un nouveau message.', tag: 'warlike-message'}).catch(() => {});
  }
  lastUnread = online ? unread : null;
  $('messageCount').textContent = !online ? 'Connectez-vous pour lire vos messages.' : unread ? unread + (unread > 1 ? ' messages non lus' : ' message non lu') : messages.length ? 'Tous les messages sont lus.' : 'Aucun message.';
  $('threadList').hidden = !!openThread;
  $('threadView').hidden = !openThread;
  if (!openThread) {
    const found = searchThreads(threads, $('threadSearch').value, nameOf);
    $('threadSearch').hidden = !threads.length;
    $('threads').replaceChildren(...found.map(({thread: t, hit}) => {
      // En recherche, l'aperçu montre le message trouvé plutôt que le dernier message du fil.
      const shown = hit || t.messages.at(-1), li = el('li', null, t.unread ? 'unread' : '');
      const open = button(null, () => openConversation(t.peer), 'grow');
      open.append(el('strong', who(t.peer)), el('span', (shown.incoming ? '' : 'Vous : ') + String(shown.body).replace(/\s+/g, ' ').slice(0, 80), 'preview'));
      li.append(open, el('small', when(shown.at)));
      if (t.unread) li.append(el('span', String(t.unread), 'badge'));
      return li;
    }));
    if (threads.length && !found.length) $('threads').append(el('li', 'Aucun message ne correspond à cette recherche.'));
    return;
  }
  const thread = threads.find(t => t.peer === openThread);
  const list = $('messageList'), pinned = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  $('threadTitle').textContent = who(openThread);
  list.replaceChildren(...(thread?.messages || []).map(m => {
    const bubble = el('div', null, 'bubble ' + (m.incoming ? 'in' : 'out'));
    bubble.append(el('p', m.body), el('small', when(m.at) + (m.incoming ? '' : ' · ' + (m.read_at ? 'Lu' : 'Enregistré'))));
    return bubble;
  }));
  if (pinned) list.scrollTop = list.scrollHeight;
  if (thread) void markRead(thread);
}

/** Ouvrir un fil le marque comme lu, comme sur un téléphone. Limité et jamais répété pour un même message. */
async function markRead(thread) {
  if (markBusy || $('messages').hidden || document.hidden) return;
  const pending = thread.messages.filter(m => m.incoming && !m.read_at && !readSent.has(m.id)).slice(0, 20);
  if (!pending.length) return;
  markBusy = true;
  const e = messageEpoch;
  try {
    for (const m of pending) {
      readSent.add(m.id);
      await account('read-message', {id: m.id});
      if (e !== messageEpoch) return;
    }
  } catch (err) {
    if (!sessionLost(err) && e === messageEpoch) $('smsStatus').textContent = err.message;
  } finally {
    markBusy = false;
  }
  if (e === messageEpoch) void loadMessages();
}

async function loadMessages() {
  if (messageBusy || !online) return;
  messageBusy = true;
  lastMessageLoad = Date.now();
  const e = messageEpoch;
  try {
    const d = await account('messages');
    if (e !== messageEpoch || !online) return;
    messages = Array.isArray(d.messages) ? d.messages : [];
    const sig = messagesSignature(messages);
    if (sig !== messageSig) { messageSig = sig; renderMessages(); }
  } catch (err) {
    if (!sessionLost(err) && e === messageEpoch && !$('messages').hidden) $('smsStatus').textContent = err.message;
  } finally {
    messageBusy = false;
  }
}

function openConversation(number) {
  openThread = number;
  $('smsStatus').textContent = '';
  showPage('messages');
  const list = $('messageList');
  list.scrollTop = list.scrollHeight;
  $('smsText').focus();
}

$('newThread').onsubmit = e => {
  e.preventDefault();
  const d = classify(new FormData(e.currentTarget).get('to'));
  if (!online || !d || d.kind !== 'internal') { $('smsStatus').textContent = 'Connexion et numéro WarLike interne requis.'; return; }
  e.currentTarget.reset();
  openConversation(d.number);
};
$('threadSearch').addEventListener('input', renderMessages);
$('threadBack').onclick = () => { openThread = null; $('smsStatus').textContent = ''; renderMessages(); };
$('threadCall').onclick = () => { if (openThread) compose(openThread); };

$('sms').onsubmit = async ev => {
  ev.preventDefault();
  const form = ev.currentTarget, submit = form.querySelector('button'), e = messageEpoch, to = openThread;
  const text = form.elements.text.value.trim();
  if (!online || !to || !text) { $('smsStatus').textContent = 'Connexion et numéro WarLike interne requis.'; return; }
  submit.disabled = true;
  try {
    await account('send-message', {number: to, text});
    if (e !== messageEpoch) return;
    form.elements.text.value = '';
    $('smsStatus').textContent = 'Message enregistré sur Networks.';
    await loadMessages();
    $('messageList').scrollTop = $('messageList').scrollHeight;
  } catch (err) {
    if (!sessionLost(err) && e === messageEpoch) $('smsStatus').textContent = err.message;
  } finally {
    submit.disabled = !online || !ownLine;
  }
};
$('smsText').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('sms').requestSubmit(); }
});

pageHooks.messages = () => { renderMessages(); void loadMessages(); };
// Onglet Messages ouvert : toutes les 3 s. Sinon toutes les 15 s, uniquement pour le compteur de non-lus.
setInterval(() => {
  const watching = !$('messages').hidden && !document.hidden;
  if (watching || Date.now() - lastMessageLoad >= 15000) void loadMessages();
}, 3000);

resetHooks.push(() => {
  messageEpoch++;
  messages = [];
  messageSig = null;
  openThread = null;
  readSent.clear();
  $('sms').reset();
  $('newThread').reset();
  $('threadSearch').value = '';
  $('smsStatus').textContent = '';
  renderMessages();
});

/* ---------- Contacts de cet appareil ---------- */

let contacts = [];
try {
  const stored = JSON.parse(localStorage.getItem('warlike.telecom.contacts') || '[]');
  if (Array.isArray(stored)) contacts = stored.filter(x => x && typeof x.name === 'string' && classify(x.number)).slice(0, 200);
} catch {}

function contactRow(name, number, extras = []) {
  const li = el('li'), label = el('span', null, 'grow');
  label.append(el('strong', name), el('small', number));
  li.append(label, button('Appeler', () => compose(number)));
  if (classify(number)?.kind === 'internal') li.append(button('Message', () => {
    if (online) openConversation(number); else $('contactStatus').textContent = 'Connectez-vous pour envoyer un message.';
  }));
  li.append(...extras);
  return li;
}
function saveContacts() {
  try { localStorage.setItem('warlike.telecom.contacts', JSON.stringify(contacts)); }
  catch { $('contactStatus').textContent = 'Stockage local indisponible.'; }
  renderContacts();
  namesChanged();
}
function renderContacts() {
  $('contactList').replaceChildren(...contacts.map((c, i) => contactRow(c.name, c.number, [
    button('Supprimer', () => { contacts.splice(i, 1); saveContacts(); }, 'danger'),
  ])));
}
$('contactForm').onsubmit = e => {
  e.preventDefault();
  const f = new FormData(e.target), d = classify(f.get('number')), name = f.get('name').trim();
  if (!d || !name || contacts.length >= 200) { $('contactStatus').textContent = 'Contact invalide ou limite atteinte.'; return; }
  contacts.push({name, number: d.number});
  $('contactStatus').textContent = '';
  saveContacts();
  e.target.reset();
};
$('clearContacts').onclick = () => {
  if (confirm('Effacer tous les contacts de ce navigateur ?')) { contacts = []; saveContacts(); }
};
renderContacts();

/* ---------- Contacts synchronisés WarLike ---------- */

let sharedGeneration = 0, sharedList = [];

function renderShared() {
  const query = $('sharedSearch').value.trim().toLocaleLowerCase();
  const shown = sharedList
    .filter(c => (c.name + ' ' + c.number).toLocaleLowerCase().includes(query))
    .sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || a.name.localeCompare(b.name, 'fr'));
  const e = sharedGeneration;
  const guarded = fn => async () => {
    if (e !== sharedGeneration) return;
    try {
      if (await fn() === false) return;
      if (e === sharedGeneration) await loadSharedContacts();
    } catch (err) {
      if (!sessionLost(err) && e === sharedGeneration) $('sharedContactStatus').textContent = err.message;
    }
  };
  $('sharedContactList').replaceChildren(...shown.map(c => contactRow((c.favorite ? '★ ' : '') + c.name + (c.blocked ? ' (bloqué)' : ''), c.number, [
    button(c.favorite ? 'Retirer des favoris' : 'Favori', guarded(() => account('contact-flags', {number: c.number, favorite: !c.favorite, blocked: !!c.blocked}))),
    button(c.blocked ? 'Débloquer' : 'Bloquer', guarded(() => confirm((c.blocked ? 'Débloquer' : 'Bloquer') + ' ce contact ?') ? account('contact-flags', {number: c.number, favorite: !!c.favorite, blocked: !c.blocked}) : false)),
    button('Supprimer', guarded(() => confirm('Supprimer ce contact partagé ?') ? account('contact-delete', {number: c.number}) : false), 'danger'),
  ])));
}

async function loadSharedContacts() {
  const e = ++sharedGeneration;
  if (!online) return;
  try {
    const d = await account('contacts');
    if (e !== sharedGeneration || !online) return;
    sharedList = Array.isArray(d.contacts) ? d.contacts : [];
    renderShared();
    namesChanged();
    $('sharedContactStatus').textContent = sharedList.length + (sharedList.length > 1 ? ' contacts' : ' contact');
  } catch (err) {
    if (!sessionLost(err) && e === sharedGeneration) $('sharedContactStatus').textContent = err.message;
  }
}
$('sharedContactRefresh').onclick = loadSharedContacts;
$('sharedSearch').addEventListener('input', renderShared);
$('sharedContactForm').onsubmit = async ev => {
  ev.preventDefault();
  if (!online) { $('sharedContactStatus').textContent = 'Connectez-vous pour synchroniser un contact.'; return; }
  const e = sharedGeneration, form = ev.currentTarget;
  try {
    await account('contact-save', Object.fromEntries(new FormData(form)));
    if (e === sharedGeneration) { form.reset(); await loadSharedContacts(); }
  } catch (err) {
    if (!sessionLost(err) && e === sharedGeneration) $('sharedContactStatus').textContent = err.message;
  }
};
pageHooks.contacts = () => { void loadSharedContacts(); };
setInterval(() => {
  if (online && !$('contacts').hidden && !document.hidden && !$('sharedContacts').contains(document.activeElement)) void loadSharedContacts();
}, 15000);

resetHooks.push(() => {
  sharedGeneration++;
  sharedList = [];
  namesChanged();
  $('sharedContactList').replaceChildren();
  $('sharedContactForm').reset();
  $('sharedSearch').value = '';
  $('sharedContactStatus').textContent = '';
});

/* ---------- Vérification d'un numéro ---------- */

let directoryEpoch = 0;
$('directoryForm').onsubmit = async ev => {
  ev.preventDefault();
  const e = ++directoryEpoch;
  const d = classify(new FormData(ev.currentTarget).get('number'));
  $('directoryResult').replaceChildren();
  if (!online || !d || d.kind !== 'internal') { $('directoryStatus').textContent = 'Connexion et numéro interne requis.'; return; }
  $('directoryStatus').textContent = 'Recherche…';
  try {
    const x = await account('directory-lookup', {number: d.number});
    if (e !== directoryEpoch || !online) return;
    if (x.number !== d.number) throw Error('Réponse invalide');
    $('directoryStatus').textContent = 'Numéro interne actif. Les permissions restent applicables.';
    $('directoryResult').append(
      button('Appeler ' + x.number, () => { if (e === directoryEpoch && online) compose(x.number); }),
      button('Message', () => { if (e === directoryEpoch && online) openConversation(x.number); }),
    );
  } catch (err) {
    if (!sessionLost(err) && e === directoryEpoch) $('directoryStatus').textContent = err.message;
  }
};
resetHooks.push(() => {
  directoryEpoch++;
  $('directoryResult').replaceChildren();
  $('directoryStatus').textContent = '';
  $('directoryForm').reset();
});

/* ---------- Récents (historique des appels) ---------- */

let historyGeneration = 0, historyCalls = [];
// Appels manqués : comptés depuis la dernière consultation de l'onglet Récents, par ligne et par appareil.
const seenKey = () => 'warlike.telecom.recentsSeen:' + ownLine;
function recentsSeen() { try { return Number(localStorage.getItem(seenKey())) || 0; } catch { return 0; } }
function markRecentsSeen() { try { localStorage.setItem(seenKey(), String(Date.now())); } catch {} }
function updateMissed() {
  if (!recentsSeen()) markRecentsSeen();   // première visite : l'historique existant n'est pas « nouveau »
  else if (!$('recents').hidden && !document.hidden) markRecentsSeen();
  const since = recentsSeen();
  const missed = historyCalls.filter(c => c.direction === 'incoming' && c.state === 'missed' && new Date(c.created_at).getTime() > since).length;
  $('missedBadge').textContent = missed > 99 ? '99+' : String(missed);
  $('missedBadge').hidden = !missed;
}
async function loadCallHistory() {
  const e = ++historyGeneration;
  if (!online) { $('historyStatus').textContent = 'Connectez-vous pour voir vos appels.'; return; }
  try {
    const d = await account('call-history');
    if (e !== historyGeneration || !online) return;
    historyCalls = Array.isArray(d.calls) ? d.calls : [];
    updateMissed();
    $('historyList').replaceChildren(...d.calls.map(c => {
      const li = el('li', null, c.state === 'missed' ? 'unread' : ''), label = el('span', null, 'grow');
      label.append(
        el('strong', (c.direction === 'incoming' ? '↙ ' : '↗ ') + who(c.number)),
        el('small', (c.direction === 'incoming' ? 'Entrant' : 'Sortant') + ' · ' + callStateLabel(c.state) + ' · ' + when(c.created_at)),
      );
      li.append(label, button('Rappeler', () => compose(c.number)));
      if (classify(c.number)?.kind === 'internal') li.append(button('Message', () => openConversation(c.number)));
      return li;
    }));
    $('historyStatus').textContent = d.calls.length + (d.calls.length > 1 ? ' appels' : ' appel');
  } catch (err) {
    if (!sessionLost(err) && e === historyGeneration) $('historyStatus').textContent = err.message;
  }
}
$('historyRefresh').onclick = loadCallHistory;
pageHooks.recents = () => { updateMissed(); void loadCallHistory(); };
setInterval(() => { if (online && !document.hidden) void loadCallHistory(); }, 30000);
resetHooks.push(() => {
  historyGeneration++;
  historyCalls = [];
  $('missedBadge').hidden = true;
  $('historyList').replaceChildren();
  $('historyStatus').textContent = '';
});

/* ---------- Sonneries ---------- */

let alertContext = null, alertTimer = null, alertKey = '';
const alertNodes = new Set();

function stopCallAlert() {
  clearInterval(alertTimer);
  alertTimer = null;
  alertKey = '';
  for (const node of alertNodes) { try { node.stop(); } catch {} }
  alertNodes.clear();
  if (navigator.vibrate) navigator.vibrate(0);
}
function playCallTone(incoming) {
  if (alertContext?.state === 'running') {
    for (const [delay, freq] of (incoming ? [[0, 440], [.24, 554]] : [[0, 425]])) {
      const o = alertContext.createOscillator(), g = alertContext.createGain(), t = alertContext.currentTime + delay;
      o.frequency.value = freq;
      g.gain.setValueAtTime(.035, t);
      g.gain.exponentialRampToValueAtTime(.001, t + .19);
      o.connect(g);
      g.connect(alertContext.destination);
      alertNodes.add(o);
      o.onended = () => { alertNodes.delete(o); o.disconnect(); g.disconnect(); };
      o.start(t);
      o.stop(t + .2);
    }
  }
  if (incoming && $('callVibration').checked && navigator.vibrate) navigator.vibrate([150, 100, 150]);
}
function updateCallAlert(calls) {
  const incoming = calls.find(c => c.callee === ownLine && c.state === 'ringing');
  const c = incoming || calls.find(c => c.caller === ownLine && c.state === 'ringing');
  if (!c || !online) { stopCallAlert(); return; }
  const key = c.id + ':' + !!incoming;
  if (key === alertKey) return;
  stopCallAlert();
  alertKey = key;
  playCallTone(!!incoming);
  alertTimer = setInterval(() => playCallTone(!!incoming), incoming ? 2200 : 3500);
}
$('enableCallSound').onclick = async () => {
  const toggle = $('enableCallSound');
  toggle.disabled = true;
  try {
    if (alertContext) {
      await alertContext.close();
      alertContext = null;
    } else {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) throw Error('Audio non pris en charge');
      alertContext = new C();
      await alertContext.resume();
    }
    stopCallAlert();
    prefs.set('ring', !!alertContext);
    toggle.setAttribute('aria-pressed', String(!!alertContext));
    toggle.textContent = alertContext ? 'Désactiver les sonneries' : 'Activer les sonneries';
  } catch (err) {
    $('noticeStatus').textContent = err.message;
  } finally {
    toggle.disabled = false;
  }
};
resetHooks.push(stopCallAlert);

// Sonnerie et vibration sont des réglages de l'appareil : ils survivent au rechargement et à la déconnexion.
$('callVibration').checked = prefs.get('vibrate');
$('callVibration').onchange = () => prefs.set('vibrate', $('callVibration').checked);
if (prefs.get('ring')) {
  // Le navigateur n'autorise le son qu'après un geste : la sonnerie se réarme au premier clic ou à la première touche.
  $('enableCallSound').textContent = 'Sonneries : en attente du premier geste';
  const arm = e => {
    document.removeEventListener('click', arm, true);
    document.removeEventListener('keydown', arm, true);
    if (!alertContext && !e.target.closest?.('#enableCallSound')) $('enableCallSound').click();
  };
  document.addEventListener('click', arm, true);
  document.addEventListener('keydown', arm, true);
}

/* ---------- Notifications navigateur et Web Push ---------- */

let noticeRenew = null, noticeEnabled = false, noticeGeneration = 0, noticeRegistration = null, noticeSeen = new Set();
function stopNoticeRenew() {
  clearInterval(noticeRenew);
  noticeRenew = null;
}

async function notifyIncoming(calls) {
  if (!noticeEnabled || !noticeRegistration || !online) return;
  const e = noticeGeneration;
  const active = calls.filter(c => c.callee === ownLine && c.state === 'ringing');
  for (const c of active) {
    if (noticeSeen.has(c.id)) continue;
    noticeSeen.add(c.id);
    if (document.hidden && e === noticeGeneration) {
      try {
        await noticeRegistration.showNotification('WarLike Telecom', {body: 'Vous avez un appel entrant.', tag: 'warlike-call', renotify: false});
        if (e !== noticeGeneration) for (const n of await noticeRegistration.getNotifications({tag: 'warlike-call'})) n.close();
      } catch (err) {
        if (e === noticeGeneration) $('noticeStatus').textContent = err.message;
      }
    }
  }
  noticeSeen = new Set(active.map(c => c.id));
  if (!active.length) for (const n of await noticeRegistration.getNotifications({tag: 'warlike-call'}).catch(() => [])) n.close();
}

async function disableNotices() {
  stopNoticeRenew();
  noticeEnabled = false;
  noticeSeen.clear();
  let failure;
  try { await account('push-revoke-session', {app: 'telecom'}); } catch (err) { failure = err; }
  const sub = await noticeRegistration.pushManager?.getSubscription();
  if (sub) await sub.unsubscribe();
  for (const n of await noticeRegistration.getNotifications()) n.close();
  if (failure) throw failure;
}

/** @returns le texte d'état à afficher, ou null si la session a changé pendant l'activation. */
async function enableNotices(e) {
  if (!('Notification' in window) || !('serviceWorker' in navigator)) throw Error('Notifications indisponibles');
  if (await Notification.requestPermission() !== 'granted') throw Error('Permission non accordée');
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  if (e !== noticeGeneration || !online) return null;
  noticeRegistration = registration;
  noticeEnabled = true;
  if (!('PushManager' in window)) return 'Alertes actives tant que Telecom reste ouvert.';
  try {
    const cfg = await account('push-config');
    if (!cfg.available || !cfg.publicKey) throw Error('VAPID indisponible');
    let sub = await registration.pushManager.getSubscription();
    if (sub) { await sub.unsubscribe(); sub = null; }
    if (e !== noticeGeneration || !online) return null;
    const key = Uint8Array.from(atob(cfg.publicKey.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
    sub = await registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
    try {
      if (e !== noticeGeneration || !online) throw Error('Session modifiée');
      await account('push-subscribe', {app: 'telecom', subscription: sub.toJSON()});
      if (e !== noticeGeneration || !online) throw Error('Session modifiée');
    } catch (err) {
      await sub.unsubscribe();
      throw err;
    }
    stopNoticeRenew();
    noticeRenew = setInterval(() => {
      if (e !== noticeGeneration || !online) return;
      account('push-subscribe', {app: 'telecom', subscription: sub.toJSON()}).catch(err => {
        stopNoticeRenew();
        $('noticeStatus').textContent = err.message;
      });
    }, 1200000);
    return 'Abonnement Push enregistré ; livraison à confirmer.';
  } catch (err) {
    return 'Alertes locales uniquement : ' + err.message;
  }
}

$('enableNotices').onclick = async () => {
  const toggle = $('enableNotices'), e = ++noticeGeneration;
  toggle.disabled = true;
  try {
    if (noticeEnabled) {
      await disableNotices();
      $('noticeStatus').textContent = 'Alertes désactivées.';
    } else {
      const status = await enableNotices(e);
      if (status !== null) $('noticeStatus').textContent = status;
    }
  } catch (err) {
    if (e === noticeGeneration) $('noticeStatus').textContent = err.message;
  } finally {
    toggle.disabled = false;
    toggle.setAttribute('aria-pressed', String(noticeEnabled));
    toggle.textContent = noticeEnabled ? 'Désactiver les notifications navigateur' : 'Activer les notifications navigateur';
  }
};
resetHooks.push(() => {
  stopNoticeRenew();
  noticeGeneration++;
  noticeEnabled = false;
  noticeSeen.clear();
  if (noticeRegistration) noticeRegistration.getNotifications().then(ns => ns.forEach(n => n.close())).catch(() => {});
  $('enableNotices').setAttribute('aria-pressed', 'false');
  $('enableNotices').textContent = 'Activer les notifications navigateur';
  $('noticeStatus').textContent = '';
});

/* ---------- Périphériques audio ---------- */

// Choix du micro et du haut-parleur, mémorisés sur l'appareil.
const audioPref = {
  get(key) { try { return localStorage.getItem('warlike.telecom.' + key) || ''; } catch { return ''; } },
  set(key, value) { try { localStorage.setItem('warlike.telecom.' + key, value); } catch {} },
};

/** Ouvre le micro choisi ; s'il a été débranché depuis, retombe sur le micro par défaut. */
async function openMicrophone() {
  const chosen = audioPref.get('mic');
  try {
    const opened = await navigator.mediaDevices.getUserMedia({audio: chosen ? {deviceId: {exact: chosen}} : true});
    void listAudioDevices();   // les noms des périphériques ne sont lisibles qu'une fois le micro autorisé
    return opened;
  } catch (err) {
    if (chosen && ['OverconstrainedError', 'NotFoundError'].includes(err.name)) {
      audioPref.set('mic', '');
      $('audioStatus').textContent = 'Le micro choisi n’est plus disponible : retour au micro par défaut.';
      return openMicrophone();
    }
    throw Error(mediaErrorMessage(err));
  }
}

function applySpeaker() {
  const audio = $('remoteAudio');
  if (typeof audio.setSinkId !== 'function') return;
  audio.setSinkId(audioPref.get('speaker')).catch(() => {
    audioPref.set('speaker', '');
    $('audioStatus').textContent = 'Le haut-parleur choisi n’est plus disponible : retour à la sortie par défaut.';
  });
}

async function listAudioDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    for (const [kind, id, pref, fallback] of [['audioinput', 'micDevice', 'mic', 'Micro '], ['audiooutput', 'speakerDevice', 'speaker', 'Sortie ']]) {
      const select = $(id), found = devices.filter(d => d.kind === kind && d.deviceId && d.deviceId !== 'default');
      select.replaceChildren(new Option('Par défaut', ''), ...found.map((d, i) => new Option(d.label || fallback + (i + 1), d.deviceId)));
      select.value = found.some(d => d.deviceId === audioPref.get(pref)) ? audioPref.get(pref) : '';
    }
    $('speakerRow').hidden = typeof $('remoteAudio').setSinkId !== 'function' || $('speakerDevice').options.length < 2;
  } catch {}
}

$('micDevice').onchange = async () => {
  audioPref.set('mic', $('micDevice').value);
  $('audioStatus').textContent = '';
  // Pendant un appel, le nouveau micro remplace l'ancien sans couper la communication.
  const c = pc, old = stream?.getAudioTracks()[0];
  if (!c || !old) return;
  try {
    const next = (await openMicrophone()).getAudioTracks()[0];
    if (pc !== c || !stream) { next.stop(); return; }
    next.enabled = old.enabled;
    await c.getSenders().find(sender => sender.track === old)?.replaceTrack(next);
    stream.removeTrack(old);
    stream.addTrack(next);
    old.stop();
  } catch (err) {
    $('audioStatus').textContent = err.message;
  }
};
$('speakerDevice').onchange = () => {
  audioPref.set('speaker', $('speakerDevice').value);
  $('audioStatus').textContent = '';
  applySpeaker();
};
navigator.mediaDevices?.addEventListener?.('devicechange', listAudioDevices);
pageHooks.line = () => { void listAudioDevices(); };
void listAudioDevices();

/* ---------- Hors ligne ---------- */

// La coque de l'application (pages, styles, scripts) est gardée en secours par sw.js :
// installée sur l'écran d'accueil, elle s'ouvre même sans réseau. Appels et messages, eux, en ont besoin.
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

let wasOffline = false;
function updateConnectivity() {
  const offline = navigator.onLine === false;
  $('offlineBanner').hidden = !offline;
  if (wasOffline && !offline) {
    // Retour du réseau : on reprend tout de suite, sans attendre la prochaine veille.
    if (online) { void poll(); void loadMessages(); }
    else refreshAccount().then(ok => { if (ok) $('authStatus').textContent = ''; }).catch(() => {});
  }
  wasOffline = offline;
}
window.addEventListener('online', updateConnectivity);
window.addEventListener('offline', updateConnectivity);
updateConnectivity();

/* ---------- Démarrage ---------- */

// Les minuteries restent en place : une page restaurée depuis le cache du navigateur doit reprendre sa veille.
window.addEventListener('pagehide', () => {
  stopCallAlert();
  close();
});

renderMessages();
renderSuggestions();
refreshAccount().catch(err => {
  // Pas encore connecté (401) : l'écran de connexion suffit, inutile d'afficher une erreur.
  if (err.status !== 401) $('authStatus').textContent = navigator.onLine === false ? 'Hors ligne : connexion impossible pour le moment.' : err.message;
});
