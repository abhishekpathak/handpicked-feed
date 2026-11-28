// Run with: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const CF = require('../lib/feed.js');

test('buildFeedUrl matches the hand-verified URL format', () => {
  const ids = ['ACoAAA5gPQwBYcNPOvXhgmD7ZRl_C4vL6hWnvjM', 'ACoAAB1234567890abcdefGHIJ-xyz'];
  assert.strictEqual(
    CF.buildFeedUrl(ids),
    'https://www.linkedin.com/search/results/content/?origin=FACETED_SEARCH' +
      '&sortBy=%5B%22date_posted%22%5D' +
      '&fromMember=%5B%22ACoAAA5gPQwBYcNPOvXhgmD7ZRl_C4vL6hWnvjM%22%2C%22ACoAAB1234567890abcdefGHIJ-xyz%22%5D'
  );
});

test('isValidId accepts member IDs and rejects everything else', () => {
  assert.ok(CF.isValidId('ACoAAA5gPQwBYcNPOvXhgmD7ZRl_C4vL6hWnvjM'));
  assert.ok(!CF.isValidId(''));
  assert.ok(!CF.isValidId('john-doe'));
  assert.ok(!CF.isValidId('ACoA"]&x=1'));
});

test('idsForFeed keeps the newest MAX_IDS people', () => {
  const people = Array.from({ length: CF.MAX_IDS + 3 }, (_, i) => ({ id: 'ACoA' + i }));
  const ids = CF.idsForFeed(people);
  assert.strictEqual(ids.length, CF.MAX_IDS);
  assert.strictEqual(ids[0], 'ACoA3');
  assert.strictEqual(ids[ids.length - 1], 'ACoA' + (CF.MAX_IDS + 2));
});
