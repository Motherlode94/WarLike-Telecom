/**
 * Reconnaît une destination saisie au clavier.
 * - Ligne WarLike : « WL-7xxxxxxxx », ou simplement ses neuf chiffres « 7xxxxxxxx » pour pouvoir
 *   la composer au pavé numérique (qui n'a pas de lettres). WL-700000000 est réservé.
 * - Numéro public : format international « +… » (7 à 15 chiffres).
 * Les espaces, points, tirets et parenthèses sont ignorés.
 */
export function classify(value) {
  if (typeof value !== 'string') return null;
  const n = value.trim().toUpperCase().replace(/[\s().-]/g, '');
  const internal = /^(?:WL)?(7[0-9]{8})$/.exec(n);
  if (internal) return internal[1] === '700000000' ? null : {kind: 'internal', number: 'WL-' + internal[1]};
  if (/^\+[1-9][0-9]{6,14}$/.test(n)) return {kind: 'public', number: n};
  return null;
}
