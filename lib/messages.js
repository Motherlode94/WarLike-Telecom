// Regroupe les messages Networks en fils de conversation, comme une application SMS.
const time = value => {
  const t = typeof value === 'number' ? value : new Date(value).getTime();
  return Number.isFinite(t) ? t : 0;
};

/**
 * @param messages liste brute { id, sender, recipient, body, created_at, read_at }
 * @param own numéro de la ligne connectée
 * @returns fils triés du plus récent au plus ancien ; messages de chaque fil du plus ancien au plus récent
 */
export function groupThreads(messages, own) {
  const threads = new Map();
  if (!Array.isArray(messages)) return [];
  for (const m of messages) {
    if (!m || typeof m.sender !== 'string' || typeof m.recipient !== 'string') continue;
    const incoming = m.recipient === own;
    const peer = incoming ? m.sender : m.recipient;
    let thread = threads.get(peer);
    if (!thread) threads.set(peer, thread = { peer, messages: [], unread: 0, last: 0 });
    thread.messages.push({ ...m, incoming, at: time(m.created_at) });
    if (incoming && !m.read_at) thread.unread++;
  }
  for (const thread of threads.values()) {
    thread.messages.sort((a, b) => a.at - b.at);
    thread.last = thread.messages.at(-1).at;
  }
  return [...threads.values()].sort((a, b) => b.last - a.last);
}

/** Signature stable : évite de redessiner les fils quand rien n'a changé. */
export function messagesSignature(messages) {
  return Array.isArray(messages) ? messages.map(m => m.id + ':' + (m.read_at || '')).join('|') : '';
}

/**
 * Recherche dans les fils : par nom du contact, numéro (chiffres seuls acceptés) ou texte d'un message.
 * @param nameOf fonction numéro → nom du contact, ou null
 * @returns [{thread, hit}] ; hit est le message le plus récent qui contient le texte, ou null si
 *          le fil correspond par son nom ou son numéro. Une recherche vide renvoie tous les fils.
 */
export function searchThreads(threads, query, nameOf = () => null) {
  const text = String(query ?? '').trim().toLocaleLowerCase();
  if (!text) return threads.map(thread => ({thread, hit: null}));
  const digits = text.replace(/[^0-9]/g, ''), numeric = /^[0-9\s.+-]+$/.test(text);
  const results = [];
  for (const thread of threads) {
    const name = (nameOf(thread.peer) || '').toLocaleLowerCase();
    // Saisie purement numérique : au moins deux chiffres, sinon tous les numéros correspondraient.
    const byPeer = name.includes(text) || (numeric ? digits.length >= 2 && thread.peer.replace(/[^0-9]/g, '').includes(digits) : thread.peer.toLocaleLowerCase().includes(text));
    const hit = thread.messages.findLast(m => String(m.body).toLocaleLowerCase().includes(text)) || null;
    if (byPeer || hit) results.push({thread, hit});
  }
  return results;
}
