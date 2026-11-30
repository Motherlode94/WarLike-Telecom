// Libellés français et petits formats partagés par l'interface. Aucune dépendance au DOM.
const CALL_STATES = {
  ringing: 'sonnerie',
  accepted: 'en cours',
  declined: 'refusé',
  ended: 'terminé',
  missed: 'manqué',
  cancelled: 'annulé',
  failed: 'échec',
  busy: 'occupé',
};
const CONNECTION_STATES = {
  new: 'initialisation',
  connecting: 'connexion en cours…',
  connected: 'en communication',
  disconnected: 'connexion interrompue',
  failed: 'échec de la connexion',
  closed: 'terminé',
};

/** État d'appel renvoyé par Networks → libellé affiché. Un état inconnu reste visible tel quel. */
export function callStateLabel(state) {
  return CALL_STATES[state] || (typeof state === 'string' && state ? state : 'inconnu');
}

/** État RTCPeerConnection → libellé affiché. */
export function connectionLabel(state) {
  return CONNECTION_STATES[state] || (typeof state === 'string' && state ? state : 'inconnu');
}

/** Durée en millisecondes → "MM:SS" ou "H:MM:SS". */
export function formatDuration(ms) {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
  const pad = n => String(n).padStart(2, '0');
  return h ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
}

/** Signature stable d'une liste d'appels : l'interface n'est redessinée que si elle change. */
export function callsSignature(calls) {
  return calls.map(c => c.id + ':' + c.state).join('|');
}
