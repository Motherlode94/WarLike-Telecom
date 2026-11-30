import test from 'node:test';
import assert from 'node:assert/strict';
import {callStateLabel, connectionLabel, formatDuration, callsSignature} from '../lib/labels.js';

test('call and connection states are shown in French, unknown ones stay visible', () => {
  assert.equal(callStateLabel('ringing'), 'sonnerie');
  assert.equal(callStateLabel('accepted'), 'en cours');
  assert.equal(callStateLabel('on-hold'), 'on-hold');
  assert.equal(callStateLabel(undefined), 'inconnu');
  assert.equal(connectionLabel('connected'), 'en communication');
  assert.equal(connectionLabel('failed'), 'échec de la connexion');
  assert.equal(connectionLabel(null), 'inconnu');
});

test('durations never go negative and roll over to hours', () => {
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(-5000), '00:00');
  assert.equal(formatDuration(NaN), '00:00');
  assert.equal(formatDuration(65_999), '01:05');
  assert.equal(formatDuration(3_725_000), '1:02:05');
});

test('call signature changes only with ids or states', () => {
  const calls = [{id: 'a', state: 'ringing', offer: 'x'}, {id: 'b', state: 'accepted'}];
  assert.equal(callsSignature(calls), callsSignature(calls.map(c => ({...c, offer: 'other'}))));
  assert.notEqual(callsSignature(calls), callsSignature([{...calls[0], state: 'accepted'}, calls[1]]));
  assert.equal(callsSignature([]), '');
});

test('media errors are explained instead of showing the raw browser message', async () => {
  const {mediaErrorMessage} = await import('../lib/labels.js');
  assert.match(mediaErrorMessage({name: 'NotAllowedError', message: 'Permission denied'}), /^Accès au micro refusé/);
  assert.match(mediaErrorMessage({name: 'NotFoundError'}), /^Aucun micro détecté/);
  assert.match(mediaErrorMessage({name: 'NotReadableError'}), /autre logiciel/);
  assert.match(mediaErrorMessage({name: 'NotAllowedError'}, 'caméra'), /^Accès à la caméra refusé/);
  assert.match(mediaErrorMessage({name: 'NotFoundError'}, 'caméra'), /^Aucune caméra détectée/);
  assert.equal(mediaErrorMessage({name: 'Weird', message: 'détail'}), 'détail');
  assert.equal(mediaErrorMessage(null), 'Accès au micro impossible.');
});
