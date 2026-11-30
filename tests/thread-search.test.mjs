import test from 'node:test';
import assert from 'node:assert/strict';
import {groupThreads, searchThreads} from '../lib/messages.js';

const own = 'WL-700000001', bob = 'WL-700000002', eve = 'WL-700000003';
const threads = groupThreads([
  {id: '1', sender: own, recipient: bob, body: 'On se voit Jeudi ?', created_at: 1, read_at: 1},
  {id: '2', sender: bob, recipient: own, body: 'Oui, jeudi à midi', created_at: 2, read_at: null},
  {id: '3', sender: eve, recipient: own, body: 'Facture envoyée', created_at: 3, read_at: null},
], own);
const nameOf = number => number === bob ? 'Bob Martin' : null;
const peers = query => searchThreads(threads, query, nameOf).map(r => r.thread.peer);

test('an empty search keeps every thread', () => {
  assert.deepEqual(peers(''), [eve, bob]);
  assert.deepEqual(peers('   '), [eve, bob]);
  assert.deepEqual(peers(undefined), [eve, bob]);
});

test('threads are found by contact name, by number and by digits only', () => {
  assert.deepEqual(peers('martin'), [bob]);
  assert.deepEqual(peers('wl-700000003'), [eve]);
  assert.deepEqual(peers('0003'), [eve]);
  assert.deepEqual(peers('zzz'), []);
});

test('message text matches ignore case and report the latest matching message', () => {
  const [result] = searchThreads(threads, 'JEUDI', nameOf);
  assert.equal(result.thread.peer, bob);
  assert.equal(result.hit.id, '2');
  assert.equal(searchThreads(threads, 'bob', nameOf)[0].hit, null, 'matched on the name, not on a message');
});

test('a single digit does not match every number', () => {
  assert.deepEqual(peers('7'), []);
});
