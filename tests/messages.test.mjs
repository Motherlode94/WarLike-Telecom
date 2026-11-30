import test from 'node:test';
import assert from 'node:assert/strict';
import {groupThreads, messagesSignature} from '../lib/messages.js';

const own = 'WL-700000001', bob = 'WL-700000002', eve = 'WL-700000003';
const messages = [
  {id: '3', sender: bob, recipient: own, body: 'tu es là ?', created_at: 3000, read_at: null},
  {id: '1', sender: own, recipient: bob, body: 'salut', created_at: 1000, read_at: 1500},
  {id: '4', sender: eve, recipient: own, body: 'bonjour', created_at: '1970-01-01T00:00:04.000Z', read_at: null},
  {id: '2', sender: bob, recipient: own, body: 'salut !', created_at: 2000, read_at: 2500},
];

test('messages are grouped by correspondent, newest thread first, oldest message first', () => {
  const threads = groupThreads(messages, own);
  assert.deepEqual(threads.map(t => t.peer), [eve, bob]);
  assert.deepEqual(threads[1].messages.map(m => m.id), ['1', '2', '3']);
  assert.deepEqual(threads[1].messages.map(m => m.incoming), [false, true, true]);
});

test('only unread incoming messages count as unread', () => {
  const [eveThread, bobThread] = groupThreads(messages, own);
  assert.equal(eveThread.unread, 1);
  assert.equal(bobThread.unread, 1);
  assert.equal(groupThreads([{id: '9', sender: own, recipient: bob, body: 'x', created_at: 1, read_at: null}], own)[0].unread, 0);
});

test('malformed input is ignored instead of breaking the list', () => {
  assert.deepEqual(groupThreads(null, own), []);
  assert.equal(groupThreads([null, {id: 'x'}, messages[0]], own).length, 1);
});

test('signature tracks ids and read state only', () => {
  assert.equal(messagesSignature(messages), messagesSignature(messages.map(m => ({...m, body: 'edited'}))));
  assert.notEqual(messagesSignature(messages), messagesSignature(messages.map(m => ({...m, read_at: 9}))));
  assert.equal(messagesSignature(undefined), '');
});
