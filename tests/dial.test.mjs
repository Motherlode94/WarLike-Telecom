import test from 'node:test';
import assert from 'node:assert/strict';
import {classify} from '../lib/dial.js';

test('internal and public stay separate', () => {
  assert.deepEqual(classify('wl-700000001'), {kind: 'internal', number: 'WL-700000001'});
  assert.deepEqual(classify('+33 1 23 45 67 89'), {kind: 'public', number: '+33123456789'});
});

test('a WarLike line can be dialled with digits only', () => {
  for (const typed of ['700000001', '700 000 001', 'WL700000001', ' wl 700-000-001 ']) {
    assert.deepEqual(classify(typed), {kind: 'internal', number: 'WL-700000001'}, typed);
  }
});

test('invalid and reserved', () => {
  for (const n of ['WL-700000000', '700000000', '112', '+00000000', 'abc', null, '70000000', '7000000012', '600000001', 'WL-+33123456789']) {
    assert.equal(classify(n), null, String(n));
  }
});
