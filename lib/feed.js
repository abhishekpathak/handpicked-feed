// Shared helpers: feed URL building and storage.
// Loaded by the content script (before content.js) and by popup.html.

(function (root) {
  'use strict';

  const FEED_BASE = 'https://www.linkedin.com/search/results/content/';

  // Most people a feed can hold. Measured Nov 2026 with real members:
  // 28 works, 29 gives an error, and 50 is worse: the filter shows
  // "50 From member" but the results are random posts. (Made-up IDs don't
  // count: LinkedIn drops them, so 500 of those "worked".) 25 leaves a margin.
  const MAX_IDS = 25;

  // Each person is stored under their own key so the list isn't capped by
  // chrome.storage.sync's 8 KB per-item limit (512 items / ~100 KB in total).
  const KEY_PREFIX = 'p:';
  const MAX_NAME_LENGTH = 100;

  const ID_PATTERN = /^ACoA[A-Za-z0-9_-]+$/;

  function buildFeedUrl(ids) {
    return (
      FEED_BASE +
      '?origin=FACETED_SEARCH' +
      '&sortBy=' + encodeURIComponent(JSON.stringify(['date_posted'])) +
      '&fromMember=' + encodeURIComponent(JSON.stringify(ids))
    );
  }

  function isValidId(id) {
    return typeof id === 'string' && ID_PATTERN.test(id);
  }

  // The newest MAX_IDS people, in the order they were added.
  function idsForFeed(people) {
    return people.slice(-MAX_IDS).map((p) => p.id);
  }

  function storage() {
    if (!root.chrome || !root.chrome.storage) {
      throw new Error(
        'Extension storage is unavailable. Open this page from the extension ' +
        '(chrome-extension://<ID>/…), not as a file.'
      );
    }
    return root.chrome.storage.sync;
  }

  // { people, invalid }: invalid counts stored records that can't be used, so
  // the popup can say so instead of dropping them silently.
  async function loadPeople() {
    const all = await storage().get(null);
    const records = Object.keys(all)
      .filter((k) => k.startsWith(KEY_PREFIX))
      .map((k) => all[k]);
    const people = records
      .filter((p) => p && isValidId(p.id))
      .sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
    return { people, invalid: records.length - people.length };
  }

  async function listPeople() {
    return (await loadPeople()).people;
  }

  // ---------------------------------------------------------------------------
  // Self-checks. Results go to chrome.storage.local (this device only) so the
  // popup can show the last failure.
  // ---------------------------------------------------------------------------

  const HEALTH_KEY = 'health';
  const LAST_FEED_KEY = 'lastFeed';

  // kind: 'profile' | 'feed'
  async function recordHealth(kind, ok, detail) {
    const got = await root.chrome.storage.local.get(HEALTH_KEY);
    const health = got[HEALTH_KEY] || {};
    health[kind] = { ok, detail: detail || '', at: Date.now() };
    await root.chrome.storage.local.set({ [HEALTH_KEY]: health });
  }

  async function getHealth() {
    return (await root.chrome.storage.local.get(HEALTH_KEY))[HEALTH_KEY] || {};
  }

  async function rememberFeedOpen(ids) {
    await root.chrome.storage.local.set({ [LAST_FEED_KEY]: { ids, at: Date.now() } });
  }

  async function takeLastFeedOpen() {
    const got = await root.chrome.storage.local.get(LAST_FEED_KEY);
    await root.chrome.storage.local.remove(LAST_FEED_KEY);
    return got[LAST_FEED_KEY] || null;
  }

  async function hasPerson(id) {
    const key = KEY_PREFIX + id;
    const got = await storage().get(key);
    return Boolean(got[key]);
  }

  class FeedFullError extends Error {
    constructor() {
      super('Your feed is full (' + MAX_IDS + ' people). Remove someone first.');
      this.name = 'FeedFullError';
    }
  }

  async function addPerson({ id, name, profileUrl }) {
    if (!isValidId(id)) throw new Error('Invalid member ID: ' + id);
    const people = await listPeople();
    if (people.length >= MAX_IDS && !people.some((p) => p.id === id)) {
      throw new FeedFullError();
    }
    const person = {
      id,
      name: String(name || 'Unknown').trim().slice(0, MAX_NAME_LENGTH),
      profileUrl: String(profileUrl || ''),
      addedAt: Date.now(),
    };
    await storage().set({ [KEY_PREFIX + id]: person });
    return person;
  }

  async function removePerson(id) {
    await storage().remove(KEY_PREFIX + id);
  }

  function isPersonKey(key) {
    return key.startsWith(KEY_PREFIX);
  }

  const api = {
    MAX_IDS,
    FeedFullError,
    buildFeedUrl,
    isValidId,
    idsForFeed,
    loadPeople,
    listPeople,
    recordHealth,
    getHealth,
    rememberFeedOpen,
    takeLastFeedOpen,
    hasPerson,
    addPerson,
    removePerson,
    isPersonKey,
  };

  root.Handpicked = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
