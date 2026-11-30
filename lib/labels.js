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

const MEDIA_WORDS = {
  micro: {to: 'au micro', none: 'Aucun micro détecté', the: 'Le micro'},
  caméra: {to: 'à la caméra', none: 'Aucune caméra détectée', the: 'La caméra'},
};

/**
 * Erreur d'accès au micro ou à la caméra → explication utile, plutôt que le message brut du navigateur.
 * @param device 'micro' ou 'caméra'
 */
export function mediaErrorMessage(error, device = 'micro') {
  const words = MEDIA_WORDS[device] || MEDIA_WORDS.micro;
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Accès ' + words.to + ' refusé. Autorise-le pour ce site dans le navigateur (icône près de l’adresse), puis réessaie.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return words.none + '. Vérifie le branchement ou choisis un autre périphérique dans les réglages.';
    case 'NotReadableError':
    case 'AbortError':
      return words.the + ' ne répond pas : un autre logiciel l’utilise peut-être.';
    default:
      return error?.message || 'Accès ' + words.to + ' impossible.';
  }
}
