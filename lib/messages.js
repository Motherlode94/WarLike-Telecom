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
