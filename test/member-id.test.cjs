// Fixtures follow the link shapes seen on a real profile page (Nov 2026),
// with made-up IDs.
const test = require('node:test');
const assert = require('node:assert');
const { resolveMemberId, parseFromMember } = require('../lib/member-id.js');

const ME = 'ACoAAAMEMEMEMEMEMEMEMEMEMEMEMEMEMEMEMEM';
const THEM = 'ACoAAA5gPQwBYcNPOvXhgmD7ZRl_C4vL6hWnvjM';
const OTHER = 'ACoAAB_otherPerson-1234567890abcdefXYZ';
const slug = 'jane-doe-23198658';

const message = (id) =>
  `https://www.linkedin.com/messaging/compose/?profileUrn=urn%3Ali%3Afsd_profile%3A${id}&recipient=${id}&screenContext=NON_SELF_PROFILE_VIEW`;
const connectionsOf = (id) =>
  `https://www.linkedin.com/search/results/people/?origin=MEMBER_PROFILE_CANNED_SEARCH&network=%5B%22F%22%5D&connectionOf=%5B%22${id}%22%5D`;
const overlay = (s, id) =>
  `https://www.linkedin.com/in/${s}/overlay/Position/2835033347/treasury/?profileId=${id}`;

test('agreeing sources give the ID', () => {
  const r = resolveMemberId({
    slug,
    cardHrefs: [message(THEM), connectionsOf(THEM), '/in/someone-else/'],
    pageHrefs: [overlay(slug, THEM), '/in/me/?miniProfileUrn=urn%3Ali%3Afs_miniProfile%3A' + ME],
  });
  assert.deepStrictEqual(r.ok, true);
  assert.strictEqual(r.id, THEM);
  assert.deepStrictEqual(Object.keys(r.sources).sort(), ['connectionOf', 'message', 'profileLink']);
});

test('a single source is enough', () => {
  assert.strictEqual(resolveMemberId({ slug, cardHrefs: [message(THEM)] }).id, THEM);
  assert.strictEqual(resolveMemberId({ slug, pageHrefs: [overlay(slug, THEM)] }).id, THEM);
  assert.strictEqual(
    resolveMemberId({ slug, search: '?miniProfileUrn=urn%3Ali%3Afs_miniProfile%3A' + THEM }).id,
    THEM
  );
});

test('slug matching is case-insensitive and ignores other profiles', () => {
  const r = resolveMemberId({
    slug: 'Jane-Doe-23198658',
    pageHrefs: [overlay(slug, THEM), overlay('someone-else', OTHER)],
  });
  assert.strictEqual(r.id, THEM);
});

test('other IDs in unrelated parameters of a same-profile link are ignored', () => {
  const r = resolveMemberId({
    slug,
    cardHrefs: [message(THEM)],
    pageHrefs: [`/in/${slug}/details/recommendations/?viewer=${OTHER}`],
  });
  assert.strictEqual(r.id, THEM);
});

test('disagreeing sources fail with conflict instead of guessing', () => {
  const r = resolveMemberId({ slug, cardHrefs: [message(THEM)], pageHrefs: [overlay(slug, OTHER)] });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'conflict');
});

test('no sources fail with not-found', () => {
  const r = resolveMemberId({ slug, cardHrefs: ['/in/someone-else/'], pageHrefs: ['/feed/'] });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.error, 'not-found');
});

test('parseFromMember reads the list, or null when missing or broken', () => {
  assert.deepStrictEqual(
    parseFromMember('?origin=X&fromMember=%5B%22' + THEM + '%22%2C%22' + OTHER + '%22%5D&sortBy=x'),
    [THEM, OTHER]
  );
  assert.strictEqual(parseFromMember('?origin=X'), null);
  assert.strictEqual(parseFromMember('?fromMember=%5Bbroken'), null);
});
